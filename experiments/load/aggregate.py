"""What repeated runs of the same experiment say together.

One run is an observation. On shared machines the same experiment gives a
different number every time, so a result is the middle of several runs, with
how far they spread.

    python aggregate.py api  <out dir> <results dir> <results dir> ...
    python aggregate.py jobs <out dir> <results dir> <results dir> ...
    python aggregate.py api  <out dir> "@before the change" <results dir> ... "@after the change" <results dir> ...

Runs are grouped by what they measured (taken from their directory name for
the request load, from the number of workers for the worker scaling). For
every figure the median of the runs is given with the lowest and the highest.

Worker scaling: a run that stopped part way counts for the steps it finished,
and a run may hold only some of the steps. So the speedup of a step is taken
against the median one-worker time of all the runs given, not against the
one-worker step of its own run, which it may not have.
Writes a table (repeated.csv, and printed as Markdown) and a chart
(repeated.png) into the out dir.

Request load: an argument that starts with @ is a note for the runs after it.
Runs of the same experiment with different notes are kept apart, which is how
the same load before and after a change ends up in one chart.
"""

from __future__ import annotations

import csv
import json
import re
import statistics
import sys
from collections import defaultdict
from datetime import datetime
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

import plot  # noqa: E402,F401  (the shared chart style)
from plot import INK_SECONDARY, MUTED, SERIES, decimal, picture, tr  # noqa: E402


def spread(values: list[float]) -> tuple[float, float, float]:
    return statistics.median(values), min(values), max(values)


def cell(values: list[float], digits: int = 0, unit: str = "") -> str:
    middle, low, high = spread(values)
    if len(values) == 1:
        return f"{middle:.{digits}f}{unit}"
    return f"{middle:.{digits}f}{unit} ({low:.{digits}f} to {high:.{digits}f})"


def whiskers(ax, positions, groups: list[list[float]], colour: str) -> None:
    """The median of each group as a dot, the lowest and highest run as a line through it."""
    for position, values in zip(positions, groups):
        middle, low, high = spread(values)
        ax.plot([position, position], [low, high], color=colour, linewidth=2, solid_capstyle="round")
        ax.plot([position], [middle], marker="o", markersize=7, color=colour, markeredgecolor="#fcfcfb", markeredgewidth=1.5)


def style(ax, title: str, unit: str) -> None:
    ax.set_title(title, pad=8)
    ax.set_ylabel(unit)
    ax.set_ylim(bottom=0)
    ax.tick_params(length=0)


# --- request load --------------------------------------------------------------

API_NAMES = {
    "browse-ramp": "ramp to {rate} requests/s",
    "browse-ramp-fixed": "ramp to {rate} requests/s, held at the smallest size",
    "browse-step": "burst to {rate} requests/s, autoscaling on",
    "browse-step-fixed": "burst to {rate} requests/s, held at the smallest size",
    "login-ramp": "logins, ramp to {rate} per second",
}


def aggregate_api(out: Path, directories: list[Path], notes: dict[Path, str]) -> None:
    groups: dict[str, list[dict]] = defaultdict(list)
    for directory in directories:
        match = re.match(r"api-(\w+)-(\w+)-(\d+)(-fixed)?-\d{8}-\d{6}$", directory.name)
        summary = directory / "summary.json"
        if not match or not summary.exists():
            print(f"skipped {directory.name}: not a finished request-load run", file=sys.stderr)
            continue
        scenario, profile, rate, fixed = match.groups()
        key = f"{scenario}-{profile}{fixed or ''}"
        name = tr(API_NAMES[key]).format(rate=rate) if key in API_NAMES else f"{key} {rate}"
        if notes.get(directory):
            name += f", {tr(notes[directory])}"
        metrics = json.loads(summary.read_text())["metrics"]
        run = {
            "median_ms": metrics["http_req_duration{scenario:load}"]["values"]["med"],
            "p95_ms": metrics["http_req_duration{scenario:load}"]["values"]["p(95)"],
            "failed_percent": metrics["http_req_failed{scenario:load}"]["values"]["rate"] * 100,
        }
        # Of the failed requests, the ones the system refused at capacity (503,
        # come again). Runs from before the load script counted them have no such figure.
        if "refused" in metrics:
            run["refused_percent"] = metrics["refused"]["values"]["rate"] * 100
        groups[name].append(run)

    figures = [("median_ms", tr("Median response time"), tr("milliseconds")),
               ("p95_ms", tr("95th percentile"), tr("milliseconds")),
               ("failed_percent", tr("Requests that failed"), tr("percent"))]
    with_refusals = any("refused_percent" in run for runs in groups.values() for run in runs)
    if with_refusals:
        figures.append(("refused_percent", tr("of which refused at capacity"), tr("percent")))

    def column(runs: list[dict], key: str) -> list[float]:
        return [run[key] for run in runs if key in run]

    rows = []
    print("| run | runs | median | 95th percentile | failed |" + (" of which refused at capacity |" if with_refusals else ""))
    print("|-----|------|--------|-----------------|--------|" + ("------------------------------|" if with_refusals else ""))
    for name, runs in groups.items():
        line = (f"| {name} | {len(runs)} | {cell(column(runs, 'median_ms'), 0, ' ms')} | {cell(column(runs, 'p95_ms'), 0, ' ms')} "
                f"| {cell(column(runs, 'failed_percent'), 2, '%')} |")
        if with_refusals:
            refused = column(runs, "refused_percent")
            line += f" {cell(refused, 2, '%') if refused else 'not counted'} |"
        print(line)
        for key, _, _ in figures:
            if not column(runs, key):
                continue
            middle, low, high = spread(column(runs, key))
            rows.append({"run": name, "runs": len(runs), "figure": key, "median": round(middle, 2), "lowest": round(low, 2), "highest": round(high, 2)})
    write_table(out, rows)

    names = list(groups)
    fig, axes = plt.subplots(1, len(figures), figsize=(4 * len(figures), 1.6 + 0.55 * len(names)), constrained_layout=True, sharey=True)
    positions = list(range(len(names)))[::-1]
    for ax, (key, title, unit) in zip(axes, figures):
        for position, name in zip(positions, names):
            values = column(groups[name], key)
            if not values:
                continue
            middle, low, high = spread(values)
            ax.plot([low, high], [position, position], color=SERIES[0], linewidth=2, solid_capstyle="round")
            # not clipped: a dot at zero sits on the edge of the chart and would be cut in half
            ax.plot([middle], [position], marker="o", markersize=7, color=SERIES[0], markeredgecolor="#fcfcfb", markeredgewidth=1.5,
                    clip_on=False, zorder=3)
            ax.annotate(decimal(f"{middle:.2f}") if key.endswith("_percent") else f"{middle:.0f}", (high, position), xytext=(8, 0),
                        textcoords="offset points", va="center", fontsize=8.5, color=INK_SECONDARY)
        ax.set_title(title, pad=8)
        ax.set_xlabel(unit)
        ax.set_xlim(left=0)
        ax.margins(x=0.18)
        ax.tick_params(length=0)
        ax.grid(axis="x")
        ax.grid(axis="y", visible=False)
    axes[0].set_yticks(positions, names)
    axes[0].set_ylim(-0.6, len(names) - 0.4)
    fig.suptitle(tr("Each dot is the median of the runs, the line reaches from the lowest to the highest run"),
                 x=0.01, ha="left", fontsize=9, color=MUTED)
    fig.savefig(picture(out, "repeated"), dpi=160)


# --- worker scaling ------------------------------------------------------------


def aggregate_jobs(out: Path, directories: list[Path], notes: dict[Path, str]) -> None:
    by_run: dict[str, list[dict]] = defaultdict(list)
    for directory in directories:
        steps = finished_steps(directory)
        if not steps:
            print(f"skipped {directory.name}: no finished step", file=sys.stderr)
        for row in steps:
            by_run[row["run"]].append(row)
    if "1" not in by_run:
        sys.exit("no run with one worker among these: there is nothing to take the speedup against")
    baseline = statistics.median(row["makespan_s"] for row in by_run["1"])
    for run, rows in by_run.items():
        for row in rows:
            # the autoscaled run has a speedup too, but no worker count to
            # divide it by, so no efficiency
            row["speedup"] = baseline / row["makespan_s"]
            row["efficiency"] = row["speedup"] / int(run) if run != "auto" else ""

    order = sorted((run for run in by_run if run != "auto"), key=int) + (["auto"] if "auto" in by_run else [])
    figures = (("makespan_s", "batch finished", 0, " s"), ("speedup", "speedup", 2, "x"), ("efficiency", "efficiency", 2, ""),
               ("run_mean_s", "one simulation takes", 0, " s"), ("wait_median_s", "wait for a worker (median)", 0, " s"))
    rows = []
    print("| workers | runs | " + " | ".join(title for _, title, _, _ in figures) + " |")
    print("|---------|------|" + "|".join("-" * (len(title) + 2) for _, title, _, _ in figures) + "|")
    for run in order:
        cells = []
        for key, _, digits, unit in figures:
            values = [float(row[key]) for row in by_run[run] if row[key] != ""]
            cells.append(cell(values, digits, unit) if values else "-")
            if values:
                middle, low, high = spread(values)
                rows.append({"run": run, "runs": len(values), "figure": key, "median": round(middle, 2), "lowest": round(low, 2), "highest": round(high, 2)})
        label = "autoscaled" if run == "auto" else run
        print(f"| {label} | {len(by_run[run])} | " + " | ".join(cells) + " |")
    write_table(out, rows)

    fixed = [run for run in order if run != "auto"]
    workers = [int(run) for run in fixed]
    fig, axes = plt.subplots(1, 3, figsize=(11.5, 3.6), constrained_layout=True)

    ax = axes[0]
    positions = list(range(len(order)))
    whiskers(ax, positions, [[float(row["makespan_s"]) for row in by_run[run]] for run in order], SERIES[0])
    ax.set_xticks(positions, ["auto" if run == "auto" else run for run in order])
    ax.set_xlim(-0.5, len(order) - 0.5)
    ax.set_xlabel(tr("workers"))
    style(ax, tr("Time to finish the batch"), tr("seconds"))

    ax = axes[1]
    ax.plot(workers, workers, color=MUTED, linewidth=1)
    whiskers(ax, workers, [[float(row["speedup"]) for row in by_run[run]] for run in fixed], SERIES[0])
    for count, run in zip(workers, fixed):
        middle = statistics.median(float(row["speedup"]) for row in by_run[run])
        ax.annotate(decimal(f"{middle:.1f}x"), (count, middle), xytext=(8, -3), textcoords="offset points", fontsize=8.5, color=INK_SECONDARY)
    ticks, labels = list(workers), [str(count) for count in workers]
    if "auto" in by_run:
        # the autoscaled run after the fixed counts, as in the other two charts;
        # it has no worker count, so it stands apart from the ideal line
        position = workers[-1] + 2
        values = [float(row["speedup"]) for row in by_run["auto"]]
        whiskers(ax, [position], [values], SERIES[0])
        middle = statistics.median(values)
        ax.annotate(decimal(f"{middle:.1f}x"), (position, middle), xytext=(8, -3), textcoords="offset points", fontsize=8.5, color=INK_SECONDARY)
        ticks.append(position)
        labels.append("auto")
    ax.set_xticks(ticks, labels)
    ax.set_xlabel(tr("workers"))
    ax.annotate(tr("ideal"), (workers[-1], workers[-1]), xytext=(-6, 0), textcoords="offset points", ha="right", va="center", fontsize=8.5, color=INK_SECONDARY)
    style(ax, tr("Speedup over one worker"), tr("times faster"))

    ax = axes[2]
    whiskers(ax, positions, [[float(row["run_mean_s"]) for row in by_run[run]] for run in order], SERIES[0])
    ax.set_xticks(positions, ["auto" if run == "auto" else run for run in order])
    ax.set_xlim(-0.5, len(order) - 0.5)
    ax.set_xlabel(tr("workers"))
    style(ax, tr("Time one simulation takes"), tr("seconds"))

    runs = max(len(values) for values in by_run.values())
    fig.suptitle(tr("{runs} runs: each dot is the median, the line reaches from the lowest to the highest run").format(runs=runs),
                 x=0.01, ha="left", fontsize=9, color=MUTED)
    fig.savefig(picture(out, "repeated"), dpi=160)


def finished_steps(directory: Path) -> list[dict]:
    """The steps of one worker-scaling run, from the record of its simulations.

    jobs.csv is written step by step, so it also holds the steps of a run that
    stopped before its end and never wrote a summary."""
    record = directory / "jobs.csv"
    if not record.exists():
        return []
    by_step: dict[str, list[dict]] = defaultdict(list)
    with open(record, newline="") as handle:
        for row in csv.DictReader(handle):
            by_step[row["run"]].append(row)
    moment = lambda text: datetime.fromisoformat(text.replace("Z", "+00:00"))  # noqa: E731
    steps = []
    for run, rows in by_step.items():
        makespan = (max(moment(row["completed_at"]) for row in rows) - min(moment(row["created_at"]) for row in rows)).total_seconds()
        steps.append({
            "run": run,
            "makespan_s": makespan,
            "run_mean_s": statistics.mean(float(row["run_s"]) for row in rows),
            "wait_median_s": statistics.median(float(row["wait_s"]) for row in rows),
        })
    return steps


def write_table(out: Path, rows: list[dict]) -> None:
    out.mkdir(parents=True, exist_ok=True)
    with open(out / "repeated.csv", "w", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=["run", "runs", "figure", "median", "lowest", "highest"])
        writer.writeheader()
        writer.writerows(rows)


if __name__ == "__main__":
    kind, out = sys.argv[1], Path(sys.argv[2])
    directories, notes, note = [], {}, ""
    for argument in sys.argv[3:]:
        if argument.startswith("@"):
            note = argument[1:]
        else:
            directories.append(Path(argument))
            notes[directories[-1]] = note
    {"api": aggregate_api, "jobs": aggregate_jobs}[kind](out, directories, notes)
