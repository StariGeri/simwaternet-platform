/**
 * Building type color mappings for all OSM building types
 * Provides consistent colors across generation and simulation views
 */

export type BuildingTypeColor = {
  dark: string;
  light: string;
};

export const BUILDING_TYPE_COLORS: Record<string, BuildingTypeColor> = {
  // =========================================================================
  // RESIDENTIAL BUILDINGS (Blue-Gray spectrum)
  // =========================================================================
  'house': { dark: '#64748B', light: '#94A3B8' },
  'apartments': { dark: '#475569', light: '#64748B' },
  'residential': { dark: '#64748B', light: '#90A4AE' },
  'detached': { dark: '#718096', light: '#A0AEC0' },
  'terrace': { dark: '#5A6C7D', light: '#85929E' },
  'semi_detached_house': { dark: '#607D8B', light: '#90A4AE' },
  'townhouse': { dark: '#546E7A', light: '#78909C' },
  'bungalow': { dark: '#6C7A89', light: '#95A5A6' },

  // =========================================================================
  // COMMERCIAL BUILDINGS (Blue-Cyan spectrum)
  // =========================================================================
  'office': { dark: '#0EA5E9', light: '#38BDF8' },
  'commercial': { dark: '#0EA5E9', light: '#4FC3F7' },
  'retail': { dark: '#06B6D4', light: '#22D3EE' },
  'shop': { dark: '#14B8A6', light: '#2DD4BF' },
  'supermarket': { dark: '#0891B2', light: '#06B6D4' },
  'store': { dark: '#0284C7', light: '#0EA5E9' },
  'mall': { dark: '#0369A1', light: '#0284C7' },
  'hotel': { dark: '#7C3AED', light: '#A78BFA' },
  'kiosk': { dark: '#10B981', light: '#34D399' },

  // =========================================================================
  // INDUSTRIAL BUILDINGS (Orange-Red spectrum)
  // =========================================================================
  'industrial': { dark: '#FB8500', light: '#FB8500' },
  'warehouse': { dark: '#F97316', light: '#FB923C' },
  'factory': { dark: '#EA580C', light: '#F97316' },
  'manufacture': { dark: '#DC2626', light: '#EF4444' },
  'service': { dark: '#F59E0B', light: '#FBBF24' },
  'container': { dark: '#D97706', light: '#F59E0B' },

  // =========================================================================
  // PUBLIC INSTITUTIONS & SERVICES (Green-Purple spectrum)
  // =========================================================================
  'hospital': { dark: '#DC2626', light: '#EF4444' },
  'school': { dark: '#16A34A', light: '#4ADE80' },
  'university': { dark: '#7C3AED', light: '#A78BFA' },
  'college': { dark: '#8B5CF6', light: '#C084FC' },
  'church': { dark: '#A855F7', light: '#D946EF' },
  'chapel': { dark: '#C026D3', light: '#E879F9' },
  'civic': { dark: '#059669', light: '#10B981' },
  'public': { dark: '#16A34A', light: '#AED581' },
  'government': { dark: '#065F46', light: '#059669' },
  'train_station': { dark: '#1E40AF', light: '#3B82F6' },
  'theatre': { dark: '#BE185D', light: '#EC4899' },

  // =========================================================================
  // INFRASTRUCTURE & OTHER (Mixed spectrum)
  // =========================================================================
  'bridge': { dark: '#4B5563', light: '#6B7280' },
  'mixed_use': { dark: '#6366F1', light: '#818CF8' },
  'shed': { dark: '#78716C', light: '#A8A29E' },
  'garage': { dark: '#57534E', light: '#78716C' },
  'garages': { dark: '#44403C', light: '#57534E' },
  'construction': { dark: '#CA8A04', light: '#EAB308' },
  'yes': { dark: '#64748B', light: '#90A4AE' },
  
  // =========================================================================
  // LEGACY FALLBACKS (for backward compatibility)
  // =========================================================================
  'apartment_building': { dark: '#475569', light: '#64748B' },
  'industrial_building': { dark: '#FB8500', light: '#FB8500' },
  'commercial_building': { dark: '#0EA5E9', light: '#4FC3F7' },
  'public_institution': { dark: '#16A34A', light: '#AED581' },
};

/**
 * Get color for a building type based on theme
 * @param type - Building type string
 * @param isDark - Whether dark theme is active
 * @returns Hex color string
 */
export function getBuildingTypeColor(type: string, isDark: boolean): string {
  const colors = BUILDING_TYPE_COLORS[type.toLowerCase()];
  if (colors) {
    return isDark ? colors.dark : colors.light;
  }
  // Fallback to residential color
  return isDark ? '#64748B' : '#90A4AE';
}

/**
 * Get all unique building types that have colors defined
 * @returns Array of building type strings
 */
export function getAvailableBuildingTypes(): string[] {
  return Object.keys(BUILDING_TYPE_COLORS);
}

/**
 * Check if a building type has a defined color
 * @param type - Building type string
 * @returns True if color is defined
 */
export function hasBuildingTypeColor(type: string): boolean {
  return type.toLowerCase() in BUILDING_TYPE_COLORS;
}

/** "apartment_building" -> "Apartment building" */
export function buildingTypeLabel(type: string): string {
  const words = type.replace(/_/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : 'Unknown';
}
