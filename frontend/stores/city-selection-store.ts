import { create } from 'zustand';

interface CitySelectionState {
  selectedCityId: number | null;
  citySelected: boolean;
  selectCity: (cityId: number) => void;
  clearSelection: () => void;
}

export const useCitySelectionStore = create<CitySelectionState>((set) => ({
  selectedCityId: null,
  citySelected: false,
  selectCity: (cityId: number) => set({ 
    selectedCityId: cityId, 
    citySelected: true 
  }),
  clearSelection: () => set({ 
    selectedCityId: null, 
    citySelected: false 
  }),
}));
