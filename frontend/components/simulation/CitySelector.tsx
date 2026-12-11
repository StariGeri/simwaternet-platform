'use client';

import { City } from '@/types/city';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useCitiesQuery } from '@/hooks/queries/use-cities-query';
import { isSharedWith } from '@/hooks/use-role';
import { useAuthStore } from '@/stores/auth-store';
import { SharedBadge } from '@/components/generation/SharedBadge';

interface CitySelectorProps {
  selectedCityId?: number;
  onCitySelect: (city: City) => void;
  disabled?: boolean;
}

export const CitySelector = ({ selectedCityId, onCitySelect, disabled = false }: CitySelectorProps) => {
  // handle error when fetching cities
  const { data: cities = [], isLoading, error } = useCitiesQuery();
  const { user } = useAuthStore();

  const handleCitySelect = (cityId: string) => {
    const city = cities.find((c: City) => c.id === parseInt(cityId));
    if (city) {
      onCitySelect(city);
    }
  };

  if (isLoading) {
    return (
      <div>
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-sm text-destructive">
        Failed to load cities: {error.message}
      </div>
    );
  }

  return (
    <Select
      value={selectedCityId?.toString() || ""}
      onValueChange={handleCitySelect}
      disabled={disabled}
    >
      <SelectTrigger>
        {/* the name alone: the badge of a shared city is in its option, and explained below the field */}
        <SelectValue placeholder="Select a city...">
          {cities.find((city: City) => city.id === selectedCityId)?.name}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {cities.map((city: City) => (
          <SelectItem key={city.id} value={city.id.toString()}>
            <span className="flex items-center gap-2">
              <span className="font-medium">{city.name}</span>
              {isSharedWith(user, city) && <SharedBadge />}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};
