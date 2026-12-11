'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Table2, LineChart } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { formatHour, formatNumber } from '@/lib/format';

export interface ChartSeries {
  label: string;
  /** A CSS colour, normally one of the --viz-series variables. */
  color: string;
  /** One value per time; null where there is none. */
  values: (number | null)[];
}

interface TimeSeriesChartProps {
  title: string;
  /** What is plotted, with its unit: the y axis has no title of its own. */
  subtitle: string;
  /** ISO timestamps, one per simulated hour, in order. */
  times: string[];
  series: ChartSeries[];
  unit: string;
  decimals?: number;
  /** A magnitude that is read against zero (a flow, a count). */
  zeroBased?: boolean;
  /** A count that holds its value until it changes. */
  stepped?: boolean;
  /**
   * The least the y axis spans. Without it a value that hardly moves (the
   * pressure of a small network varies in the fifth decimal) would be drawn
   * as if it swung from the bottom of the chart to the top.
   */
  minSpan?: number;
}

const HEIGHT = 220;
const MARGIN = { top: 12, right: 16, bottom: 28, left: 48 };

/** About `count` round values that cover [min, max]. */
function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    const pad = Math.abs(min) > 0 ? Math.abs(min) * 0.1 : 1;
    min -= pad;
    max += pad;
  }
  const rawStep = (max - min) / count;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rawStep) ?? 10 * magnitude;
  const ticks: number[] = [];
  let tick = Math.floor(min / step) * step;
  for (;;) {
    ticks.push(Number(tick.toFixed(10)));
    if (tick >= max - step * 1e-9) break;
    tick += step;
  }
  return ticks;
}

/** The fewest decimals that print every tick exactly, so the labels of one axis look alike. */
function tickDecimals(ticks: number[]): number {
  for (let decimals = 0; decimals < 6; decimals += 1) {
    if (ticks.every((tick) => Math.abs(tick - Number(tick.toFixed(decimals))) < 1e-9)) return decimals;
  }
  return 6;
}

/** Positions of the labels under the x axis: midnights for a long run, every few hours for a short one. */
function timeTicks(times: string[]): { index: number; label: string }[] {
  const hourOf = (iso: string) => Number(iso.slice(11, 13));
  const dayLabel = (iso: string) =>
    new Date(iso).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });

  const days = new Set(times.map((time) => time.slice(0, 10))).size;
  if (days <= 2) {
    const every = days === 1 ? 3 : 6;
    return times
      .map((time, index) => ({ index, time }))
      .filter(({ time }) => hourOf(time) % every === 0)
      .map(({ index, time }) => ({
        index,
        label: hourOf(time) === 0 && days > 1 ? dayLabel(time) : `${time.slice(11, 13)}:00`,
      }));
  }
  const midnights = times.map((time, index) => ({ index, time })).filter(({ time }) => hourOf(time) === 0);
  const every = Math.ceil(midnights.length / 8);
  return midnights.filter((_, i) => i % every === 0).map(({ index, time }) => ({ index, label: dayLabel(time) }));
}

/**
 * Hourly values of a run as lines, with a readout that follows the pointer
 * (or the arrow keys) and the same values as a table.
 */
export function TimeSeriesChart({
  title,
  subtitle,
  times,
  series,
  unit,
  decimals = 1,
  zeroBased = false,
  stepped = false,
  minSpan = 0,
}: TimeSeriesChartProps) {
  const id = useId();
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [asTable]);

  const plot = useMemo(() => {
    const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null && Number.isFinite(v));
    let low = zeroBased ? 0 : Math.min(...all, Infinity);
    let high = Math.max(...all, zeroBased ? 1 : -Infinity);
    if (high - low < minSpan) {
      const middle = (low + high) / 2;
      low = zeroBased ? 0 : middle - minSpan / 2;
      high = zeroBased ? minSpan : middle + minSpan / 2;
    }
    const ticks = niceTicks(low, high);
    return {
      ticks,
      tickDecimals: tickDecimals(ticks),
      min: ticks[0],
      max: ticks[ticks.length - 1],
      hasData: all.length > 0,
    };
  }, [series, zeroBased, minSpan]);

  const innerWidth = Math.max(width - MARGIN.left - MARGIN.right, 0);
  const innerHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const x = (index: number) => MARGIN.left + (times.length > 1 ? (index / (times.length - 1)) * innerWidth : innerWidth / 2);
  const y = (value: number) => MARGIN.top + innerHeight - ((value - plot.min) / (plot.max - plot.min)) * innerHeight;
  const baseline = MARGIN.top + innerHeight;

  /** The line of one series, broken wherever a value is missing. */
  const linePath = (values: (number | null)[]) => {
    let path = '';
    let drawing = false;
    values.forEach((value, index) => {
      if (value === null || !Number.isFinite(value)) {
        drawing = false;
        return;
      }
      if (!drawing) {
        path += `M${x(index)},${y(value)}`;
      } else if (stepped) {
        path += `H${x(index)}V${y(value)}`;
      } else {
        path += `L${x(index)},${y(value)}`;
      }
      drawing = true;
    });
    return path;
  };

  const areaPath = (values: (number | null)[]) => {
    const first = values.findIndex((value) => value !== null);
    const last = values.length - 1 - [...values].reverse().findIndex((value) => value !== null);
    if (first < 0) return '';
    return `${linePath(values)}L${x(last)},${baseline}L${x(first)},${baseline}Z`;
  };

  const nearest = (clientX: number) => {
    const bounds = frame.current?.getBoundingClientRect();
    if (!bounds || times.length === 0) return null;
    const ratio = innerWidth > 0 ? (clientX - bounds.left - MARGIN.left) / innerWidth : 0;
    return Math.min(Math.max(Math.round(ratio * (times.length - 1)), 0), times.length - 1);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    setActive((current) => Math.min(Math.max((current ?? (step > 0 ? -1 : times.length)) + step, 0), times.length - 1));
  };

  const single = series.length === 1;
  const readoutOnLeft = active !== null && x(active) > MARGIN.left + innerWidth / 2;

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0 pb-2">
        <div className="space-y-1">
          <CardTitle className="text-base">{title}</CardTitle>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="shrink-0 text-muted-foreground"
          onClick={() => setAsTable((current) => !current)}
          aria-pressed={asTable}
        >
          {asTable ? (
            <LineChart className="mr-1.5 h-4 w-4" aria-hidden="true" />
          ) : (
            <Table2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
          )}
          {asTable ? 'Chart' : 'Table'}
        </Button>
      </CardHeader>
      <CardContent>
        {/* One series is named by the title. The row keeps its height, so charts side by side line up. */}
        <ul className="mb-2 flex min-h-4 flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {!single &&
            series.map((s) => (
              <li key={s.label} className="flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-4 rounded-full" style={{ background: s.color }} />
                {s.label}
              </li>
            ))}
        </ul>

        {asTable ? (
          <div className="max-h-[220px] overflow-auto rounded-md border">
            <table className="w-full text-sm tabular-nums">
              <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Hour (UTC)</th>
                  {series.map((s) => (
                    <th key={s.label} className="px-3 py-2 text-right font-medium">
                      {s.label} ({unit})
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {times.map((time, index) => (
                  <tr key={time} className="border-t">
                    <td className="px-3 py-1.5">{formatHour(time)}</td>
                    {series.map((s) => (
                      <td key={s.label} className="px-3 py-1.5 text-right">
                        {s.values[index] === null ? '-' : formatNumber(s.values[index] as number, decimals)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div
            ref={frame}
            className="relative rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
            style={{ height: HEIGHT }}
            tabIndex={0}
            role="img"
            aria-label={`${title}: ${subtitle}. Use the left and right arrow keys to read the values, or switch to the table.`}
            aria-describedby={active !== null ? `${id}-readout` : undefined}
            onKeyDown={onKeyDown}
            onBlur={() => setActive(null)}
            onPointerMove={(event) => setActive(nearest(event.clientX))}
            onPointerLeave={() => setActive(null)}
          >
            {width > 0 && plot.hasData && (
              <svg width={width} height={HEIGHT} className="block" aria-hidden="true">
                {plot.ticks.map((tick) => (
                  <g key={tick}>
                    <line
                      x1={MARGIN.left}
                      x2={MARGIN.left + innerWidth}
                      y1={y(tick)}
                      y2={y(tick)}
                      stroke={tick === plot.min ? 'var(--viz-axis)' : 'var(--viz-grid)'}
                      strokeWidth={1}
                    />
                    <text
                      x={MARGIN.left - 8}
                      y={y(tick)}
                      dy="0.32em"
                      textAnchor="end"
                      className="fill-muted-foreground text-[11px] tabular-nums"
                    >
                      {formatNumber(tick, plot.tickDecimals)}
                    </text>
                  </g>
                ))}
                {timeTicks(times).map(({ index, label }) => (
                  <text
                    key={index}
                    x={x(index)}
                    y={baseline + 18}
                    textAnchor={index === 0 ? 'start' : 'middle'}
                    className="fill-muted-foreground text-[11px]"
                  >
                    {label}
                  </text>
                ))}

                {single && <path d={areaPath(series[0].values)} fill={series[0].color} opacity={0.1} />}
                {series.map((s) => (
                  <path
                    key={s.label}
                    d={linePath(s.values)}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                ))}

                {active !== null && (
                  <g>
                    <line
                      x1={x(active)}
                      x2={x(active)}
                      y1={MARGIN.top}
                      y2={baseline}
                      stroke="var(--viz-axis)"
                      strokeWidth={1}
                    />
                    {series.map((s) => {
                      const value = s.values[active];
                      return value === null ? null : (
                        <circle
                          key={s.label}
                          cx={x(active)}
                          cy={y(value)}
                          r={4}
                          fill={s.color}
                          stroke="hsl(var(--card))"
                          strokeWidth={2}
                        />
                      );
                    })}
                  </g>
                )}
              </svg>
            )}

            {width > 0 && !plot.hasData && (
              <p className="flex h-full items-center justify-center text-sm text-muted-foreground">No values</p>
            )}

            {active !== null && plot.hasData && (
              <div
                id={`${id}-readout`}
                role="status"
                className="pointer-events-none absolute top-2 z-10 min-w-[9rem] rounded-md border bg-popover px-3 py-2 text-popover-foreground shadow-md"
                style={readoutOnLeft ? { right: width - x(active) + 12 } : { left: x(active) + 12 }}
              >
                <p className="mb-1 text-xs text-muted-foreground">{formatHour(times[active])}</p>
                {series.map((s) => (
                  <p key={s.label} className="flex items-center gap-2 text-sm">
                    <span className="inline-block h-0.5 w-3 shrink-0 rounded-full" style={{ background: s.color }} />
                    <span className="font-semibold tabular-nums">
                      {s.values[active] === null ? '-' : `${formatNumber(s.values[active] as number, decimals)} ${unit}`}
                    </span>
                    {!single && <span className="text-xs text-muted-foreground">{s.label}</span>}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
