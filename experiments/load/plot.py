"""Charts of an experiment's results.

    python plot.py api  <results dir>     # request load: k6.csv + cluster.csv -> api.png
    python plot.py jobs <results dir>     # worker scaling: summary.csv + timeline.csv -> jobs.png, timeline.png

Each figure is a column of small charts that share the time axis, one measure
per chart: quantities with different units never share a y-axis. The numbers
behind every chart are the CSV files next to it.

PLOT_LANG=hu writes the same charts with Hungarian labels, next to the English
ones, as <name>.hu.png.
"""

from __future__ import annotations

import csv
import os
import statistics
import sys
from collections import defaultdict
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import matplotlib.ticker  # noqa: E402

# Colours: a categorical palette checked for colour-blind separation, used in
# this fixed order. Text and axes use the ink colours, never a series colour.
SERIES = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4"]
CRITICAL = "#d03b3b"
WARNING = "#eda100"
SURFACE, INK, INK_SECONDARY, MUTED, GRID, AXIS = "#fcfcfb", "#0b0b0b", "#52514e", "#898781", "#e1e0d9", "#c3c2b7"

BUCKET_SECONDS = 5

# The charts in a second language. Terms that are English everywhere (worker,
# replica, pod, CPU request, autoscaling) stay English.
LANG = os.environ.get("PLOT_LANG", "en")
HUNGARIAN = {
    "answered": "megválaszolt",
    "failed": "sikertelen",
    "{rate}/s failed": "{rate}/s sikertelen",
    "refused at capacity": "elutasítva (a szolgáltatás betelt)",
    "{rate}/s refused": "{rate}/s elutasítva",
    "of which refused at capacity": "ebből elutasítva (a szolgáltatás betelt)",
    "Requests per second": "Kérések másodpercenként",
    "requests / s": "kérés / s",
    "median": "medián",
    "95th percentile": "95. percentilis",
    "Response time": "Válaszidő",
    "milliseconds": "ezredmásodperc",
    "a copy is added above 70%": "70% fölött új replika indul",
    "CPU use, as a share of what the pods reserved": "CPU-használat a podok CPU requestjének arányában",
    "percent": "százalék",
    "Copies running": "Futó replikák",
    "  ({names} stayed at {count})": "  ({names}: végig {count})",
    "pods": "pod",
    "CPU in use, all copies of a component together": "Felhasznált CPU komponensenként, az összes replika együtt",
    "cores": "mag",
    "seconds since the load started": "másodperc a terhelés kezdete óta",
    "Time to finish the batch": "A feladatköteg elkészülési ideje",
    "seconds": "másodperc",
    "workers": "workerek száma",
    "ideal": "ideális",
    "measured": "mért",
    "Speedup over one worker": "Gyorsulás egy workerhez képest",
    "times faster": "gyorsulás (szorzó)",
    "Time a job waits for a worker": "Egy feladat várakozása workerre",
    "jobs waiting": "várakozó feladatok",
    "jobs running": "futó feladatok",
    "workers ready": "kész workerek",
    "Autoscaling during the batch": "Autoscaling a feladatköteg futása közben",
    "count": "darab",
    "seconds since the batch was submitted": "másodperc a feladatköteg beküldése óta",
    "Median response time": "Medián válaszidő",
    "Requests that failed": "Sikertelen kérések",
    "Each dot is the median of the runs, the line reaches from the lowest to the highest run":
        "A pont a futások mediánja, a vonal a legkisebb és a legnagyobb futás közötti tartomány",
    "{runs} runs: each dot is the median, the line reaches from the lowest to the highest run":
        "{runs} futás: a pont a medián, a vonal a legkisebb és a legnagyobb futás közötti tartomány",
    "Time one simulation takes": "Egy szimuláció futási ideje",
    "ramp to {rate} requests/s": "fokozatos emelés {rate} kérés/s-ig",
    "ramp to {rate} requests/s, held at the smallest size": "fokozatos emelés {rate} kérés/s-ig, rögzített 2 replikával",
    "burst to {rate} requests/s, autoscaling on": "hirtelen ugrás {rate} kérés/s-ra, autoscalinggel",
    "burst to {rate} requests/s, held at the smallest size": "hirtelen ugrás {rate} kérés/s-ra, rögzített 2 replikával",
    "logins, ramp to {rate} per second": "bejelentkezések, emelés {rate}/s-ig",
    "health check apart from the requests": "health check a kérésektől függetlenül",
    "14 November, no limit": "november 14., korlát nélkül",
    "15 November, no limit": "november 15., korlát nélkül",
    "15 November, with the limit": "november 15., korláttal",
}


def tr(text: str) -> str:
    """The text in the language of the chart. A text without a translation is
    a mistake in the table above, so it is said out loud."""
    if LANG != "hu":
        return text
    if text not in HUNGARIAN:
        print(f"no Hungarian text for: {text!r}", file=sys.stderr)
    return HUNGARIAN.get(text, text)


def decimal(number: str) -> str:
    """A number as the chart's language writes it: Hungarian uses a decimal comma."""
    return number.replace(".", ",") if LANG == "hu" else number


def picture(directory: Path, name: str) -> Path:
    """Where a chart goes: <name>.png, or <name>.hu.png in Hungarian."""
    return directory / (f"{name}.png" if LANG == "en" else f"{name}.{LANG}.png")

if LANG == "hu":
    import locale
    try:
        locale.setlocale(locale.LC_NUMERIC, "hu_HU.UTF-8")
        plt.rcParams["axes.formatter.use_locale"] = True
    except locale.Error:
        pass   # the axes then keep a decimal point

plt.rcParams.update({
    "figure.facecolor": SURFACE, "axes.facecolor": SURFACE, "savefig.facecolor": SURFACE,
    "font.family": "sans-serif", "font.size": 9,
    "text.color": INK, "axes.labelcolor": INK_SECONDARY, "axes.titlecolor": INK,
    "axes.edgecolor": AXIS, "axes.linewidth": 0.8,
    "xtick.color": MUTED, "ytick.color": MUTED, "xtick.labelcolor": INK_SECONDARY, "ytick.labelcolor": INK_SECONDARY,
    "axes.grid": True, "axes.grid.axis": "y", "axes.axisbelow": True, "grid.color": GRID, "grid.linewidth": 0.8, "grid.linestyle": "-",
    "axes.spines.top": False, "axes.spines.right": False, "axes.spines.left": False,
    "lines.linewidth": 2, "lines.solid_capstyle": "round", "lines.solid_joinstyle": "round",
    "legend.frameon": False, "legend.fontsize": 8.5,
    "axes.titlesize": 10, "axes.titleweight": "bold", "axes.titlelocation": "left",
})


def read(path: Path) -> list[dict]:
    with open(path, newline="") as handle:
        return list(csv.DictReader(handle))


def percentile(values: list[float], share: float) -> float:
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, round(share * (len(ordered) - 1)))]


def label_end(ax, x: float, y: float, text: str, shift: float = 0) -> None:
    """A value written at the end of its line, in ink. shift moves it up or
    down, in points."""
    ax.annotate(text, (x, y), xytext=(6, shift), textcoords="offset points", va="center", fontsize=8.5, color=INK_SECONDARY)


def label_ends(ax, x: float, labels: list[tuple[float, str]]) -> None:
    """Values at the ends of several lines of one chart. Lines that end close
    together would get their labels on top of each other, so the labels are
    spread to at least a line of text apart, keeping their order."""
    ax.set_ylim(bottom=0)
    low, high = ax.get_ylim()
    height = ax.get_window_extent().height * 72 / ax.figure.dpi  # of the plot, in points
    spacing, previous = 11, None
    for y, text in sorted(labels):
        at = (y - low) / (high - low) * height
        if previous is not None and at - previous < spacing:
            at = previous + spacing
        label_end(ax, x, y, text, shift=at - (y - low) / (high - low) * height)
        previous = at


def finish(ax, title: str, unit: str = "", legend_row: bool = False) -> None:
    """Title on the first line; the legend, when there is one, on a line of its
    own between the title and the plot, where it cannot cover a line, a label
    or the title. A chart with a single series gets no legend: its title names
    the series."""
    handles, _ = ax.get_legend_handles_labels()
    has_legend = len(handles) >= 2
    if has_legend:
        ax.legend(loc="lower left", bbox_to_anchor=(0, 1), ncols=len(handles), borderaxespad=0.3,
                  handlelength=1.4, columnspacing=1.4)
    # legend_row: keep the line free even without a legend, so that the titles
    # of charts standing side by side line up
    ax.set_title(title, pad=24 if has_legend or legend_row else 8)
    if unit:
        ax.set_ylabel(unit)
    ax.set_ylim(bottom=0)
    ax.tick_params(length=0)
    ax.margins(x=0.02)


# --- request load --------------------------------------------------------------


def plot_api(results: Path) -> None:
    samples = [row for row in read(results / "k6.csv") if row["scenario"] == "load"]
    durations = [row for row in samples if row["metric_name"] == "http_req_duration"]
    if not durations:
        raise SystemExit("no load samples in k6.csv")
    start = min(int(row["timestamp"]) for row in durations)

    by_bucket: dict[int, list[dict]] = defaultdict(list)
    for row in durations:
        by_bucket[(int(row["timestamp"]) - start) // BUCKET_SECONDS].append(row)
    buckets = sorted(by_bucket)
    # the last bucket is usually cut short, which would read as a drop in load
    if len(buckets) > 2:
        buckets = buckets[:-1]
    seconds = [bucket * BUCKET_SECONDS for bucket in buckets]
    answered = [sum(1 for r in by_bucket[b] if r["expected_response"] == "true") / BUCKET_SECONDS for b in buckets]
    # Requests the system refused because it was at capacity (the load script
    # counts them) are shown apart from the ones that failed in any other way.
    refusals: dict[int, float] = defaultdict(float)
    for row in samples:
        if row["metric_name"] == "refused":
            refusals[(int(row["timestamp"]) - start) // BUCKET_SECONDS] += float(row["metric_value"])
    refused = [refusals[b] / BUCKET_SECONDS for b in buckets]
    failed = [max(0.0, sum(1 for r in by_bucket[b] if r["expected_response"] != "true") / BUCKET_SECONDS - refused[i])
              for i, b in enumerate(buckets)]
    median = [statistics.median(float(r["metric_value"]) for r in by_bucket[b]) for b in buckets]
    p95 = [percentile([float(r["metric_value"]) for r in by_bucket[b]], 0.95) for b in buckets]

    # the cluster, on the same clock: seconds since the first request of the load
    cluster = read(results / "cluster.csv")
    from datetime import datetime

    series: dict[str, list[tuple[float, float]]] = defaultdict(list)
    for row in cluster:
        at = datetime.fromisoformat(row["time"]).timestamp() - start
        if -BUCKET_SECONDS <= at:
            series[row["series"]].append((at, float(row["value"])))
    services = ["gateway", "auth", "city", "simulation", "frontend"]
    # a service keeps its colour in every chart, whichever others are shown with it
    colour = {service: SERIES[index] for index, service in enumerate(services)}
    # the services that were scaled out; a copy that is briefly not ready
    # (its node is being replaced, say) does not make a service one of them
    moved = [s for s in services if (ready := [value for _, value in series.get(f"ready/{s}", [])]) and max(ready) > ready[0]]
    steady = [s for s in services if s not in moved]

    shown = moved or services
    # what the pods really use, where the recording has it: the services
    # shown, and the database every one of their requests ends in
    used = {name: series.get(f"cpu_millicores/{name}", []) for name in [*shown, "postgres"]}
    has_usage = any(used.values())

    panels = 3 + (1 if moved else 0) + (1 if has_usage else 0)
    fig, axes = plt.subplots(panels, 1, figsize=(8.2, 2.25 * panels), sharex=True, constrained_layout=True)

    ax = axes[0]
    ax.plot(seconds, answered, color=SERIES[0], label=tr("answered"))
    ends = [(answered[-1], f"{answered[-1]:.0f}/s")]
    if any(refused):
        ax.plot(seconds, refused, color=WARNING, label=tr("refused at capacity"))
        ends.append((refused[-1], tr("{rate}/s refused").format(rate=f"{refused[-1]:.0f}")))
    if any(failed):
        ax.plot(seconds, failed, color=CRITICAL, label=tr("failed"))
        ends.append((failed[-1], tr("{rate}/s failed").format(rate=f"{failed[-1]:.0f}")))
    finish(ax, tr("Requests per second"), tr("requests / s"))
    label_ends(ax, seconds[-1], ends)

    ax = axes[1]
    ax.plot(seconds, median, color=SERIES[0], label=tr("median"))
    ax.plot(seconds, p95, color=SERIES[1], label=tr("95th percentile"))
    finish(ax, tr("Response time"), tr("milliseconds"))
    label_ends(ax, seconds[-1], [(median[-1], f"{median[-1]:.0f} ms"), (p95[-1], f"{p95[-1]:.0f} ms")])

    ax = axes[2]
    for service in shown:
        points = series.get(f"cpu_percent/{service}", [])
        if points:
            ax.plot([p[0] for p in points], [p[1] for p in points], color=colour[service], label=service)
    ax.axhline(70, color=MUTED, linewidth=1)
    ax.annotate(tr("a copy is added above 70%"), (0, 70), xycoords=("axes fraction", "data"), xytext=(4, 3),
                textcoords="offset points", ha="left", fontsize=8, color=INK_SECONDARY)
    only = f" ({shown[0]})" if len(shown) == 1 else ""
    finish(ax, tr("CPU use, as a share of what the pods reserved") + only, tr("percent"))

    if moved:
        ax = axes[3]
        ends: dict[float, list[str]] = defaultdict(list)
        for service in moved:
            points = series[f"ready/{service}"]
            ax.step([p[0] for p in points], [p[1] for p in points], where="post", color=colour[service], label=service)
            ends[points[-1][1]].append(service)
        only = f" ({moved[0]})" if len(moved) == 1 else ""
        note = tr("  ({names} stayed at {count})").format(
            names=", ".join(steady), count=f"{series[f'ready/{steady[0]}'][0][1]:.0f}") if steady else ""
        finish(ax, tr("Copies running") + only + note, tr("pods"))
        # lines that end on the same number share one label
        last = max(points[-1][0] for points in (series[f"ready/{service}"] for service in moved))
        label_ends(ax, last, [(value, f"{value:.0f}") for value in ends])
        ax.yaxis.get_major_locator().set_params(integer=True)

    if has_usage:
        ax = axes[-1]
        for name, points in used.items():
            if points:
                # the database is not one of the services: it gets ink, not a series colour
                ax.plot([p[0] for p in points], [p[1] / 1000 for p in points],
                        color=colour.get(name, INK_SECONDARY), label="PostgreSQL" if name == "postgres" else name)
        finish(ax, tr("CPU in use, all copies of a component together"), tr("cores"))

    axes[-1].set_xlabel(tr("seconds since the load started"))
    fig.savefig(picture(results, "api"), dpi=160)

    by_request(results, samples, durations)

    print(f"{'seconds':>8} {'answered/s':>11} {'refused/s':>10} {'failed/s':>9} {'median ms':>10} {'p95 ms':>8}")
    step = max(1, len(buckets) // 12)
    for i in range(0, len(buckets), step):
        print(f"{seconds[i]:8d} {answered[i]:11.1f} {refused[i]:10.1f} {failed[i]:9.1f} {median[i]:10.1f} {p95[i]:8.1f}")


def by_request(results: Path, samples: list[dict], durations: list[dict]) -> None:
    """Which kind of request was served, refused or failed: by-request.md.

    The total of a run hides who failed. The kinds of request end in different
    services, so this table shows which service gave way and which only
    suffered with it."""
    refused: dict[str, float] = defaultdict(float)
    for row in samples:
        if row["metric_name"] == "refused":
            refused[row["name"]] += float(row["metric_value"])
    kinds: dict[str, list[dict]] = defaultdict(list)
    for row in durations:
        kinds[row["name"]].append(row)

    lines = ["| request | requests | served | refused at capacity | failed otherwise | served: median | served: 95th percentile |",
             "|---------|----------|--------|---------------------|------------------|----------------|-------------------------|"]
    for name, rows in sorted(kinds.items(), key=lambda kind: -len(kind[1])):
        served = sorted(float(row["metric_value"]) for row in rows if row["expected_response"] == "true")
        share = lambda count: f"{100 * count / len(rows):.2f}%"  # noqa: E731
        times = (f"{statistics.median(served):.0f} ms", f"{percentile(served, 0.95):.0f} ms") if served else ("-", "-")
        lines.append(f"| {name} | {len(rows)} | {share(len(served))} | {share(refused[name])} "
                     f"| {share(len(rows) - len(served) - refused[name])} | {times[0]} | {times[1]} |")
    (results / "by-request.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines) + "\n")


# --- worker scaling ------------------------------------------------------------


def plot_jobs(results: Path) -> None:
    summary = read(results / "summary.csv")
    fixed = [row for row in summary if row["workers"]]
    auto = next((row for row in summary if not row["workers"]), None)

    fig, axes = plt.subplots(1, 3, figsize=(11, 3.5), constrained_layout=True)
    names = [row["workers"] for row in fixed] + (["auto"] if auto else [])
    rows = fixed + ([auto] if auto else [])
    colours = [SERIES[0]] * len(fixed) + ([SERIES[1]] if auto else [])
    width = 0.2

    ax = axes[0]
    values = [float(row["makespan_s"]) for row in rows]
    ax.bar(names, values, width=width, color=colours)
    for name, value in zip(names, values):
        ax.annotate(f"{value:.0f}s", (name, value), xytext=(0, 3), textcoords="offset points", ha="center", fontsize=8.5, color=INK_SECONDARY)
    finish(ax, tr("Time to finish the batch"), tr("seconds"), legend_row=True)
    ax.set_xlabel(tr("workers"))

    ax = axes[1]
    workers = [int(row["workers"]) for row in fixed]
    if fixed and fixed[0]["speedup"]:
        speedup = [float(row["speedup"]) for row in fixed]
        ax.plot(workers, workers, color=MUTED, linewidth=1, label=tr("ideal"))
        ax.plot(workers, speedup, color=SERIES[0], marker="o", markersize=5, label=tr("measured"))
        for w, s in zip(workers, speedup):
            ax.annotate(decimal(f"{s:.1f}x"), (w, s), xytext=(0, 7), textcoords="offset points", ha="center", fontsize=8.5, color=INK_SECONDARY)
        ax.set_xticks(workers)
    finish(ax, tr("Speedup over one worker"), tr("times faster"), legend_row=True)
    ax.set_xlabel(tr("workers"))

    ax = axes[2]
    positions = list(range(len(rows)))
    medians = [float(row["wait_median_s"]) for row in rows]
    p95s = [float(row["wait_p95_s"]) for row in rows]
    half = 0.1
    ax.bar([p - half for p in positions], medians, width=0.17, color=SERIES[0], label=tr("median"))
    ax.bar([p + half for p in positions], p95s, width=0.17, color=SERIES[1], label=tr("95th percentile"))
    ax.set_xticks(positions, names)
    finish(ax, tr("Time a job waits for a worker"), tr("seconds"), legend_row=True)
    ax.set_xlabel(tr("workers"))
    fig.savefig(picture(results, "jobs"), dpi=160)

    # what the autoscaler did, over time
    timeline = [row for row in read(results / "timeline.csv") if row["run"] == "auto"]
    if timeline:
        fig, ax = plt.subplots(figsize=(8.2, 3.2), constrained_layout=True)
        seconds = [float(row["seconds"]) for row in timeline]
        for index, (key, label) in enumerate((("waiting", "jobs waiting"), ("running", "jobs running"), ("ready", "workers ready"))):
            values = [float(row[key]) for row in timeline]
            ax.step(seconds, values, where="post", color=SERIES[index], label=tr(label))
            finish(ax, tr("Autoscaling during the batch"), tr("count"))
        ax.yaxis.get_major_locator().set_params(integer=True)
        ax.set_xlabel(tr("seconds since the batch was submitted"))
        fig.savefig(picture(results, "timeline"), dpi=160)


if __name__ == "__main__":
    kind, directories = sys.argv[1], [Path(argument) for argument in sys.argv[2:]]
    {"api": plot_api, "jobs": plot_jobs}[kind](*directories)
