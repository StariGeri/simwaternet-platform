'use client';

import { AlertTriangle } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ConditionBar } from '@/components/dashboard/ConditionBar';
import { StatTile } from '@/components/dashboard/StatTile';
import { TimeSeriesChart } from '@/components/dashboard/TimeSeriesChart';
import { formatDateRange, formatHour, formatMoment, formatNumber } from '@/lib/format';
import { junctionLabel, pipeLabel, sinkLabel } from '@/lib/simulation-adapter';
import { ComponentKind, RunSummary } from '@/types/simulation';

const KIND: Record<ComponentKind, { name: string; label: (id: number) => string }> = {
  junction: { name: 'Junction', label: junctionLabel },
  pipe: { name: 'Pipe', label: pipeLabel },
  sink: { name: 'Sink', label: sinkLabel },
};

const percent = (value: number | null) => (value === null ? '-' : `${formatNumber(value, 1)}%`);
const years = (value: number | null) => (value === null ? '-' : `${formatNumber(value)} y`);

/** A finished simulation in figures. Everything shown here comes from the results of that run. */
export function RunSummaryView({ summary }: { summary: RunSummary }) {
  const { totals, network, condition, anomalies, hours, params } = summary;
  const times = hours.map((hour) => hour.time);
  const components = network.junctions + network.pipes + network.sinks;
  const days = Math.round(totals.simulated_hours / 24);

  return (
    <Tabs defaultValue="overview" className="space-y-6">
      <TabsList>
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="condition">Condition</TabsTrigger>
        <TabsTrigger value="anomalies">
          Anomalies
          <span className="ml-1.5 rounded-full bg-background px-1.5 text-xs tabular-nums text-muted-foreground">
            {formatNumber(anomalies.total)}
          </span>
        </TabsTrigger>
      </TabsList>

      <TabsContent value="overview" className="space-y-6">
        {network.junctions_without_supply > 0 && (
          <div className="flex items-start gap-3 rounded-lg border bg-card px-4 py-3 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--viz-warning)' }} aria-hidden="true" />
            <p>
              <span className="font-medium">
                {formatNumber(network.junctions_without_supply)} of {formatNumber(network.junctions)} junctions are cut
                off from the water source.
              </span>{' '}
              <span className="text-muted-foreground">
                The generated network of this city has a part that no pipe connects to the rest. There is no pressure
                there, and those junctions are left out of the pressure figures.
              </span>
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile
            label="Water delivered"
            value={formatNumber(totals.water_delivered_m3, 1)}
            unit="m³"
            detail={`Over ${days === 1 ? 'one day' : `${days} days`}, to ${formatNumber(network.buildings)} buildings`}
          />
          <StatTile
            label="Peak demand"
            value={totals.peak_consumption_kg_per_s === null ? '-' : formatNumber(totals.peak_consumption_kg_per_s, 2)}
            unit="l/s"
            detail={totals.peak_consumption_time ? `At ${formatHour(totals.peak_consumption_time)}` : undefined}
          />
          <StatTile
            label="Mean pressure"
            value={totals.mean_pressure_bar === null ? '-' : formatNumber(totals.mean_pressure_bar, 3)}
            unit="bar"
            detail={
              totals.min_pressure_bar === null
                ? undefined
                : `Lowest at any supplied junction: ${formatNumber(totals.min_pressure_bar, 3)} bar`
            }
          />
          <StatTile
            label="Components with an anomaly"
            value={formatNumber(anomalies.total)}
            detail={`Of ${formatNumber(components)} junctions, pipes and sinks`}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <TimeSeriesChart
            title="Water demand"
            subtitle="Consumption of all buildings by the hour, in litres per second"
            times={times}
            series={[
              { label: 'Demand', color: 'var(--viz-series-1)', values: hours.map((hour) => hour.consumption_kg_per_s) },
            ]}
            unit="l/s"
            decimals={2}
            zeroBased
          />
          <TimeSeriesChart
            title="Pressure"
            subtitle="Pressure at the junctions by the hour, in bar. It sags when demand is high."
            times={times}
            series={[
              { label: 'Mean of the junctions', color: 'var(--viz-series-1)', values: hours.map((hour) => hour.mean_pressure_bar) },
              { label: 'Lowest junction', color: 'var(--viz-series-2)', values: hours.map((hour) => hour.min_pressure_bar) },
            ]}
            unit="bar"
            decimals={3}
            minSpan={0.02}
          />
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">The run</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm md:grid-cols-4">
              <div>
                <dt className="text-muted-foreground">Simulated period</dt>
                <dd className="mt-0.5 font-medium">{formatDateRange(params.start_date, params.end_date)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Component age</dt>
                <dd className="mt-0.5 font-medium">Up to {params.age} years</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Injected anomalies</dt>
                <dd className="mt-0.5 font-medium">{formatNumber(params.random_anomalies ?? 0)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Computed</dt>
                <dd className="mt-0.5 font-medium">{summary.completed_at ? formatMoment(summary.completed_at) : '-'}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Junctions</dt>
                <dd className="mt-0.5 font-medium tabular-nums">{formatNumber(network.junctions)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Pipes</dt>
                <dd className="mt-0.5 font-medium tabular-nums">
                  {formatNumber(network.pipes)}, {formatNumber(network.pipe_length_km, 1)} km
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Sinks</dt>
                <dd className="mt-0.5 font-medium tabular-nums">{formatNumber(network.sinks)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Buildings</dt>
                <dd className="mt-0.5 font-medium tabular-nums">{formatNumber(network.buildings)}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="condition" className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Wear at the end of the run</CardTitle>
            <CardDescription>
              Wear is a percentage that grows with age and load. A component counts as warning above{' '}
              {summary.wear_bands.warning_above}% and as critical above {summary.wear_bands.critical_above}%.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-8">
            <ConditionBar title="Junctions" condition={condition.junctions} bands={summary.wear_bands} />
            <ConditionBar title="Pipes" condition={condition.pipes} bands={summary.wear_bands} />
            <ConditionBar title="Sinks" condition={condition.sinks} bands={summary.wear_bands} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Most worn components</CardTitle>
            <CardDescription>The ten components with the highest wear at the end of the run.</CardDescription>
          </CardHeader>
          <CardContent>
            {summary.most_worn.length === 0 ? (
              <p className="text-sm text-muted-foreground">No components.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr className="border-b">
                      <th className="py-2 pr-4 font-medium">Component</th>
                      <th className="py-2 pr-4 font-medium">Kind</th>
                      <th className="py-2 pr-4 text-right font-medium">Wear</th>
                      <th className="py-2 pr-4 text-right font-medium">Age</th>
                      <th className="py-2 font-medium">Anomaly</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.most_worn.map((component) => (
                      <tr key={`${component.kind}-${component.id}`} className="border-b last:border-0">
                        <td className="py-2 pr-4 font-mono">{KIND[component.kind].label(component.id)}</td>
                        <td className="py-2 pr-4">{KIND[component.kind].name}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">{percent(component.wear)}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">{years(component.age)}</td>
                        <td className="py-2">
                          {component.anomalous ? (
                            <span className="inline-flex items-center gap-1.5">
                              <AlertTriangle className="h-4 w-4" style={{ color: 'var(--viz-critical)' }} aria-hidden="true" />
                              Yes
                            </span>
                          ) : (
                            <span className="text-muted-foreground">No</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="anomalies" className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatTile label="Junctions" value={formatNumber(anomalies.junctions)} detail={`Of ${formatNumber(network.junctions)}`} />
          <StatTile label="Pipes" value={formatNumber(anomalies.pipes)} detail={`Of ${formatNumber(network.pipes)}`} />
          <StatTile label="Sinks" value={formatNumber(anomalies.sinks)} detail={`Of ${formatNumber(network.sinks)}`} />
        </div>

        <TimeSeriesChart
          title="Components with an anomaly"
          subtitle="An anomaly stays on its component, so the count only grows during a run"
          times={times}
          series={[
            { label: 'Components', color: 'var(--viz-series-1)', values: hours.map((hour) => hour.anomalous_components) },
          ]}
          unit="components"
          decimals={0}
          zeroBased
          stepped
        />

        <Card>
          <CardHeader>
            <CardTitle className="text-base">When each anomaly appeared</CardTitle>
            <CardDescription>
              {anomalies.total === 0
                ? 'No component became anomalous in this run.'
                : anomalies.listed.length < anomalies.total
                  ? `The first ${formatNumber(anomalies.listed.length)} of ${formatNumber(anomalies.total)}, in order of time.`
                  : 'Every component that became anomalous, in order of time. Hours are in UTC.'}
            </CardDescription>
          </CardHeader>
          {anomalies.listed.length > 0 && (
            <CardContent>
              <div className="max-h-[420px] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
                    <tr className="border-b">
                      <th className="py-2 pr-4 font-medium">Hour</th>
                      <th className="py-2 pr-4 font-medium">Component</th>
                      <th className="py-2 pr-4 font-medium">Kind</th>
                      <th className="py-2 pr-4 text-right font-medium">Wear then</th>
                      <th className="py-2 text-right font-medium">Age</th>
                    </tr>
                  </thead>
                  <tbody>
                    {anomalies.listed.map((anomaly) => (
                      <tr key={`${anomaly.kind}-${anomaly.id}`} className="border-b last:border-0">
                        <td className="py-2 pr-4 tabular-nums">{formatHour(anomaly.time)}</td>
                        <td className="py-2 pr-4 font-mono">{KIND[anomaly.kind].label(anomaly.id)}</td>
                        <td className="py-2 pr-4">{KIND[anomaly.kind].name}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">{percent(anomaly.wear)}</td>
                        <td className="py-2 text-right tabular-nums">{years(anomaly.age)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          )}
        </Card>
      </TabsContent>
    </Tabs>
  );
}
