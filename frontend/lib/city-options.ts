import { CityTemplate } from "@/types/city";

/**
 * What a city can be generated from. The styles are the generator's own
 * (services/simulation/procedural_city_generator), and the descriptions say
 * what each of them produces.
 */
export const CITY_STYLES: { value: CityTemplate; label: string; description: string }[] = [
  {
    value: "default",
    label: "Town",
    description: "A few main roads with side streets branching off. A small network that simulates in seconds.",
  },
  {
    value: "historic",
    label: "Historic",
    description: "Winding streets that grow outwards on uneven ground. More buildings than a town of the same size.",
  },
  {
    value: "mountain",
    label: "Mountain",
    description: "One winding main road on steep terrain, with few side streets and few buildings.",
  },
  {
    value: "metropolis",
    label: "Metropolis",
    description: "Six dense grid districts joined by highways, with hundreds of buildings. The slowest to generate and to simulate.",
  },
];

/** Side of the square area, in metres. The service accepts 500 to 3000. */
export const CITY_SIZES: { value: number; label: string }[] = [
  { value: 1000, label: "Small" },
  { value: 1500, label: "Medium" },
  { value: 2000, label: "Large" },
];

export const DEFAULT_CITY_STYLE: CityTemplate = "default";
export const DEFAULT_CITY_SIZE = 1000;
// what the API accepts: the city keeps its seed in a 32-bit signed column
export const MAX_CITY_SEED = 2 ** 31 - 1;

export const cityStyleLabel = (template?: string | null) =>
  CITY_STYLES.find((style) => style.value === template)?.label ?? "Town";

export const kilometres = (metres: number) => `${(metres / 1000).toLocaleString("en-GB")} km`;
