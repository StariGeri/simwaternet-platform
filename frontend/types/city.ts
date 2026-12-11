/** The styles the generator can make. */
export type CityTemplate = 'default' | 'historic' | 'mountain' | 'metropolis';

export interface City {
  id: number;
  /** The user who generated the city. Only they and admins may change it. */
  owner_id?: number;
  name?: string;
  /** Sides of the generated area, in metres. */
  width: number;
  height: number;
  template?: CityTemplate;
  /** The same style, size and seed always give the same city. */
  seed?: number;
  created_at: string;
}

/** What a city is generated from. */
export interface NewCity {
  name: string;
  template: CityTemplate;
  /** Side of the square area, in metres. */
  size: number;
  /** Left out, the generator picks one. */
  seed?: number;
}

/** A generation job. It has no city until it has finished. */
export interface GenerationJob {
  job_id: string;
  status: 'queued' | 'started' | 'finished' | 'failed';
  type: 'generate';
  city_id: number | null;
  created_at: string;
  started_at?: string | null;
  completed_at?: string | null;
  /** What was asked for. Jobs from before names were stored have no name. */
  params: {
    name?: string;
    template?: string;
    seed?: number | null;
    width?: number;
    height?: number;
  };
}
