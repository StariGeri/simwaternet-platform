import {
  CityNetwork,
  Junction,
  Pipe,
  RunDayResults,
  SimulationDayData,
  SimulationHourData,
  SimulationRunParams,
  Sink,
} from '@/types/simulation';

/**
 * The API returns a run as flat rows (one per component and hour) that only
 * carry what changes over time. The views work on one hour at a time and
 * expect every component with its position and connections. This module joins
 * the two.
 */

const pad = (id: number) => id.toString().padStart(6, '0');

export const junctionLabel = (id: number) => `JUN-${pad(id)}`;
export const pipeLabel = (id: number) => `PIP-${pad(id)}`;
export const sinkLabel = (id: number) => `SNK-${pad(id)}`;

/** "2026-03-07T14:00:00+00:00" -> "14:00". Run times are stored in UTC. */
export const hourKeyOf = (time: string) => `${time.slice(11, 13)}:00`;

export const hourKey = (hour: number) => `${hour.toString().padStart(2, '0')}:00`;

const num = (value: number | null | undefined, fallback = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/** Every date of a run, in order. */
export function runDates(params: Pick<SimulationRunParams, 'start_date' | 'end_date'>): string[] {
  const dates: string[] = [];
  const day = new Date(`${params.start_date}T00:00:00Z`);
  const end = new Date(`${params.end_date}T00:00:00Z`);
  while (day <= end) {
    dates.push(day.toISOString().slice(0, 10));
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return dates;
}

export function toDayData(results: RunDayResults, network: CityNetwork): SimulationDayData {
  const junctions = new Map(network.junctions.map((j) => [j.id, j]));
  const pipes = new Map(network.pipes.map((p) => [p.id, p]));
  const sinks = new Map(network.sinks.map((s) => [s.id, s]));

  const day: SimulationDayData = {};
  const hourOf = (time: string): SimulationHourData => {
    const key = hourKeyOf(time);
    if (!day[key]) {
      day[key] = { junctions: [], pipes: [], sinks: [] };
    }
    return day[key];
  };

  for (const row of results.junctions) {
    const stored = junctions.get(row.junction_id);
    if (!stored) continue;
    const d = row.details;
    hourOf(row.time).junctions.push({
      id: junctionLabel(row.junction_id),
      time_hour: Number(row.time.slice(11, 13)),
      coordinates: stored.coordinates,
      height_m: stored.height_m,
      is_source: stored.is_source,
      p_bar_max: num(stored.p_bar_max),
      pn_bar: num(row.p_bar),
      wear: num(row.wear),
      anomaly: row.anomaly,
      age: num(d.age),
      age_factor: num(d.age_factor),
      age_wear_threshold: num(d.age_wear_threshold),
      pressure_drop: num(d.pressure_drop),
      pressure_factor: num(d.pressure_factor),
      previous_wear: num(d.previous_wear),
    } satisfies Junction);
  }

  for (const row of results.pipes) {
    const stored = pipes.get(row.pipe_id);
    if (!stored) continue;
    const d = row.details;
    hourOf(row.time).pipes.push({
      id: pipeLabel(row.pipe_id),
      time_hour: Number(row.time.slice(11, 13)),
      from_junction: junctionLabel(stored.from_junction),
      to_junction: junctionLabel(stored.to_junction),
      diameter_mm: stored.diameter_m != null ? stored.diameter_m * 1000 : undefined,
      length_m: stored.length_km != null ? stored.length_km * 1000 : undefined,
      material: stored.material ?? undefined,
      k_mm: d.new_k_mm ?? d.base_k_mm ?? undefined,
      base_k_mm: d.base_k_mm ?? null,
      max_k_mm: d.max_k_mm ?? null,
      new_k_mm: d.new_k_mm ?? null,
      v_mean_m_per_s: num(row.v_mean_m_per_s),
      p_from_bar: num(row.p_from_bar),
      p_to_bar: num(row.p_to_bar),
      mdot_from_kg_per_s: num(row.mdot_kg_per_s),
      mdot_to_kg_per_s: num(d.mdot_to_kg_per_s),
      vdot_m3_per_s: num(d.vdot_m3_per_s),
      reynolds: num(d.reynolds),
      wear: num(row.wear),
      anomaly: row.anomaly,
      age: num(d.age),
      age_factor: num(d.age_factor),
      age_wear_threshold: num(d.age_wear_threshold),
      intensity_factor: num(d.intensity_factor),
      turbulence_factor: num(d.turbulence_factor),
      previous_wear: num(d.previous_wear),
    } satisfies Pipe);
  }

  for (const row of results.sinks) {
    const stored = sinks.get(row.sink_id);
    if (!stored) continue;
    const d = row.details;
    hourOf(row.time).sinks.push({
      id: sinkLabel(row.sink_id),
      time_hour: Number(row.time.slice(11, 13)),
      junction_id: junctionLabel(stored.junction_id),
      building_id: stored.building_id ?? undefined,
      mdot_kg_per_s: num(row.mdot_kg_per_s),
      wear: num(row.wear),
      anomaly: row.anomaly,
      age: num(d.age),
      age_factor: num(d.age_factor),
      age_wear_threshold: num(d.age_wear_threshold),
      consumption_factor: num(d.consumption_factor),
      hourly_flow: num(d.hourly_flow),
      intensity_factor: num(d.intensity_factor),
      max_hourly_consumption: num(d.max_hourly_consumption),
      previous_wear: num(d.previous_wear),
    } satisfies Sink);
  }

  return day;
}
