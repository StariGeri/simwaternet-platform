// All OSM building types supported by the system
export type BuildingType =
  // Residential
  | 'house'
  | 'apartments'
  | 'residential'
  | 'detached'
  | 'terrace'
  | 'semi_detached_house'
  | 'townhouse'
  | 'bungalow'
  // Commercial
  | 'office'
  | 'commercial'
  | 'retail'
  | 'shop'
  | 'supermarket'
  | 'store'
  | 'mall'
  | 'hotel'
  | 'kiosk'
  // Industrial
  | 'industrial'
  | 'warehouse'
  | 'factory'
  | 'manufacture'
  | 'service'
  | 'container'
  // Public/Institutional
  | 'hospital'
  | 'school'
  | 'university'
  | 'college'
  | 'church'
  | 'chapel'
  | 'civic'
  | 'public'
  | 'government'
  | 'train_station'
  | 'theatre'
  // Infrastructure & Other
  | 'bridge'
  | 'mixed_use'
  | 'shed'
  | 'garage'
  | 'garages'
  | 'construction'
  | 'yes'
  // Legacy types (for backward compatibility)
  | 'apartment_building'
  | 'industrial_building'
  | 'commercial_building'
  | 'public_institution';

export interface Building {
  id: number;
  center: [number, number];
  width: number;
  height: number;
  building_type: BuildingType;
  angle: number;
  corners?: [number, number][]; // Optional corners for precise building shapes
  /** Floor area in m². The water demand of the building follows from it. */
  area?: number;
}

export interface Road {
  start: [number, number];
  end: [number, number];
  time_delay: number;
  is_highway: boolean;
}

export interface GenCityData {
  roads: Road[];
  buildings: Building[];
}

/**
 * A road is equivalent to 2 junctions and a pipe between them
 */
export interface SimCityData {
  junctions: Junction[];
  pipes: Pipe[];
  sinks: Sink[];
}

/**
 * Daily simulation data with hourly data points (0-23)
 */
export interface DailySimCityData {
  [hour: number]: SimCityData;
}

/**
 * A junction is a start or end point of a pipe
 */
export interface Junction {
  coordinates: [number, number];
  id: string;
  p_bar_max: number | null;
  time_hour: number;
  is_source: boolean;
}

export interface Pipe {
  diameter_mm: number | null;
  from_junction: string | null;
  id: string;
  k_mm: number | null;
  length_m: number | null;
  material: string | null;
  mdot_from_kg_per_s: number | null;
  mdot_to_kg_per_s: number | null;
  p_from_bar: number | null;
  p_to_bar: number | null;
  time_hour: number;
  to_junction: string | null;
  v_mean_m_per_s: number | null;
  vdot_m3_per_s: number | null;
}

export interface Sink {
  mdot_kg_per_s: number | null;
  id: string;
  time_hour: number;
  building_id: number | null;
  default_mdot_kg_per_s: number | null;
  junction_id: string | null;
}
