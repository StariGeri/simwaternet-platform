export interface Junction {
  age: number;
  age_factor: number;
  age_wear_threshold: number;
  anomaly: number;
  coordinates: [number, number];
  height_m: number;
  id: string;
  is_source: boolean;
  p_bar_max: number;
  pn_bar: number;
  pressure_drop: number;
  pressure_factor: number;
  previous_wear: number;
  time_hour: number;
  wear: number;
}

export interface Pipe {
  age: number;
  age_factor: number;
  age_wear_threshold: number;
  anomaly: number;
  base_k_mm: number | null;
  diameter_mm?: number;
  from_junction: string;
  id: string;
  intensity_factor: number;
  k_mm?: number;
  length_m?: number;
  material?: string;
  max_k_mm: number | null;
  mdot_from_kg_per_s: number;
  mdot_to_kg_per_s: number;
  new_k_mm: number | null;
  p_from_bar: number;
  p_to_bar: number;
  previous_wear: number;
  reynolds: number;
  time_hour: number;
  to_junction: string;
  turbulence_factor: number;
  v_mean_m_per_s: number;
  vdot_m3_per_s: number;
  wear: number;
}

export interface Sink {
  age: number;
  age_factor: number;
  age_wear_threshold: number;
  anomaly: number;
  consumption_factor: number;
  hourly_flow: number;
  id: string;
  intensity_factor: number;
  max_hourly_consumption: number;
  mdot_kg_per_s: number;
  previous_wear: number;
  time_hour: number;
  wear: number;
  junction_id?: string;
  building_id?: number;
}

export interface SimulationHourData {
  junctions: Junction[];
  pipes: Pipe[];
  sinks: Sink[];
}

export interface SimulationDayData {
  [hour: string]: SimulationHourData;
}

export interface SimulationData {
  [date: string]: SimulationDayData;
}

// --- Runs, as the simulation service stores them ---------------------------

export type RunStatus = 'queued' | 'started' | 'finished' | 'failed';

export interface SimulationRunParams {
  start_date: string; // YYYY-MM-DD
  end_date: string;
  day_type: 'weekday' | 'weekend' | null;
  age: number;
  random_anomalies: number;
}

/** A simulation job of one city. */
export interface SimulationRun {
  job_id: string;
  status: RunStatus;
  type: 'simulate';
  city_id: number;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  params: SimulationRunParams;
  /** Hours computed so far, while it runs; null before it has started. */
  hours_done?: number | null;
  /** Every hour of every day of the run. */
  hours_total?: number | null;
}

export interface NewSimulation {
  startDate: string;
  endDate: string;
  ageUpperBound?: number;
  randomAnomalies?: number;
}

// --- One day of results, as the API returns it ------------------------------

type StateDetails = Record<string, number | null>;

export interface JunctionStateRow {
  time: string;
  junction_id: number;
  p_bar: number | null;
  wear: number | null;
  anomaly: number;
  details: StateDetails;
}

export interface PipeStateRow {
  time: string;
  pipe_id: number;
  v_mean_m_per_s: number | null;
  p_from_bar: number | null;
  p_to_bar: number | null;
  mdot_kg_per_s: number | null;
  wear: number | null;
  anomaly: number;
  details: StateDetails;
}

export interface SinkStateRow {
  time: string;
  sink_id: number;
  mdot_kg_per_s: number | null;
  wear: number | null;
  anomaly: number;
  details: StateDetails;
}

export interface RunDayResults {
  junctions: JunctionStateRow[];
  pipes: PipeStateRow[];
  sinks: SinkStateRow[];
}

// --- The stored water network of a city (part of the city detail) -----------

export interface NetworkJunction {
  id: number;
  coordinates: [number, number];
  height_m: number;
  is_source: boolean;
  p_bar_max?: number | null;
}

export interface NetworkPipe {
  id: number;
  from_junction: number;
  to_junction: number;
  diameter_m?: number | null;
  length_km?: number | null;
  material?: string | null;
}

export interface NetworkSink {
  id: number;
  junction_id: number;
  building_id: number | null;
}

export interface CityNetwork {
  junctions: NetworkJunction[];
  pipes: NetworkPipe[];
  sinks: NetworkSink[];
}

// --- A finished run in figures (GET /jobs/{id}/summary) ---------------------

export type ComponentKind = 'junction' | 'pipe' | 'sink';

/** One kind of component at the last simulated hour. */
export interface Condition {
  total: number;
  healthy: number;
  warning: number;
  critical: number;
  anomalous: number;
  mean_wear: number | null;
  max_wear: number | null;
}

export interface HourSummary {
  time: string;
  mean_pressure_bar: number | null;
  min_pressure_bar: number | null;
  consumption_kg_per_s: number;
  /** An anomaly stays on its component, so this only grows during a run. */
  anomalous_components: number;
}

export interface RunAnomaly {
  kind: ComponentKind;
  id: number;
  /** The hour the component became anomalous. */
  time: string;
  wear: number | null;
  age: number | null;
}

export interface WornComponent {
  kind: ComponentKind;
  id: number;
  wear: number;
  age: number | null;
  anomalous: boolean;
}

export interface RunSummary {
  job_id: string;
  city_id: number;
  params: SimulationRunParams;
  started_at: string | null;
  completed_at: string | null;
  /** Wear is a percentage; above these it counts as warning and as critical. */
  wear_bands: { warning_above: number; critical_above: number };
  network: {
    junctions: number;
    pipes: number;
    sinks: number;
    buildings: number;
    pipe_length_km: number;
    /** Junctions that no pipe connects to the water source. They are left out of the pressure figures. */
    junctions_without_supply: number;
  };
  totals: {
    simulated_hours: number;
    water_delivered_m3: number;
    mean_pressure_bar: number | null;
    min_pressure_bar: number | null;
    peak_consumption_kg_per_s: number | null;
    peak_consumption_time: string | null;
  };
  condition: { junctions: Condition; pipes: Condition; sinks: Condition };
  hours: HourSummary[];
  anomalies: {
    total: number;
    junctions: number;
    pipes: number;
    sinks: number;
    /** In order of time. A long run lists the first ones only; `total` counts all. */
    listed: RunAnomaly[];
  };
  most_worn: WornComponent[];
}
