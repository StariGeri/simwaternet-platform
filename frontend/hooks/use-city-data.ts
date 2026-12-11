import { useCityQuery } from './queries';

export function useCityData(cityId?: number | null) {
  const { data, isLoading, error } = useCityQuery(cityId);

  return {
    cityData: data?.cityData || null,
    bounds: data?.bounds || null,
    isLoading,
    error: error?.message || null,
  };
}
