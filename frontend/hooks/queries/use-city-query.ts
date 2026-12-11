"use client";

import { useQuery } from "@tanstack/react-query";
import { getCityById } from "@/server/cities";
import { readFromServer } from "@/lib/server-read";
import { GenCityData, Road, Building, BuildingType } from "@/types/building";

interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

// Define types for the API response
interface ApiRoad {
  start: [number, number];
  end: [number, number];
  width: number;
  start_height: number;
  end_height: number;
  road_type: string;
}

interface ApiBuilding {
  id: number;
  center: [number, number];
  width: number;
  height: number;
  angle: number;
  building_type: string;
  terrain_height?: number;
  corners?: [number, number][];
  area?: number;
}

interface ApiCityData {
  id: number;
  seed: number;
  width: number;
  height: number;
  created_at: string | null;
  name: string;
  template: string;
  roads: ApiRoad[];
  buildings: ApiBuilding[];
}

interface TransformedCityData {
  cityData: GenCityData;
  bounds: Bounds;
}

// Helper function to convert API building type to BuildingType
// Now simply validates and passes through the string type
const mapBuildingType = (apiType: string): BuildingType => {
  // Return the API type as-is since we now support all OSM types
  // This allows the backend to send any OSM building type
  return apiType.toLowerCase() as BuildingType;
};

const transformCityData = (apiData: ApiCityData): TransformedCityData => {
  // Transform API data to match CityData format
  const data: GenCityData = {
    roads: apiData.roads.map((road: ApiRoad) => ({
      start: [road.start[0], road.start[1]],
      end: [road.end[0], road.end[1]],
      time_delay: 0, // Default value
      is_highway: road.road_type === "highway",
    })),
    buildings: apiData.buildings.map((building: ApiBuilding) => ({
      id: building.id,
      center: [building.center[0], building.center[1]] as [number, number],
      width: building.width,
      height: building.height,
      angle: building.angle,
      corners: building.corners,
      building_type: mapBuildingType(building.building_type),
      area: building.area,
    })),
  };

  // Calculate bounds
  const bounds = data.roads.reduce(
    (acc: Bounds, road: Road) => {
      acc.minX = Math.min(acc.minX, road.start[0], road.end[0]);
      acc.maxX = Math.max(acc.maxX, road.start[0], road.end[0]);
      acc.minZ = Math.min(acc.minZ, road.start[1], road.end[1]);
      acc.maxZ = Math.max(acc.maxZ, road.start[1], road.end[1]);
      return acc;
    },
    { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity }
  );

  // Update bounds with building dimensions
  data.buildings.forEach((building: Building) => {
    bounds.minX = Math.min(
      bounds.minX,
      building.center[0] - building.width / 2
    );
    bounds.maxX = Math.max(
      bounds.maxX,
      building.center[0] + building.width / 2
    );
    bounds.minZ = Math.min(
      bounds.minZ,
      building.center[1] - building.height / 2
    );
    bounds.maxZ = Math.max(
      bounds.maxZ,
      building.center[1] + building.height / 2
    );
  });

  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerZ = (bounds.minZ + bounds.maxZ) / 2;

  // Calculate scale factor based on the size of the city
  const width = bounds.maxX - bounds.minX;
  const depth = bounds.maxZ - bounds.minZ;
  const scaleFactor = Math.max(width, depth) / 800;

  // Transform the data for 2D view
  const transformedData: GenCityData = {
    roads: data.roads.map((road: Road) => ({
      ...road,
      start: [
        (road.start[0] - centerX) / scaleFactor,
        (road.start[1] - centerZ) / scaleFactor,
      ],
      end: [
        (road.end[0] - centerX) / scaleFactor,
        (road.end[1] - centerZ) / scaleFactor,
      ],
    })),
    buildings: data.buildings.map((building: Building) => {
      // Make sure width and height are properly scaled
      const scaledWidth = building.width / scaleFactor;
      const scaledHeight = building.height / scaleFactor;

      const transformedCorners = building.corners?.map(
        (corner) =>
          [
            (corner[0] - centerX) / scaleFactor,
            (corner[1] - centerZ) / scaleFactor,
          ] as [number, number]
      );

      return {
        ...building,
        center: [
          (building.center[0] - centerX) / scaleFactor,
          (building.center[1] - centerZ) / scaleFactor,
        ] as [number, number],
        width: scaledWidth,
        height: scaledHeight,
        corners: transformedCorners,
      };
    }),
  };

  const transformedBounds = {
    minX: (bounds.minX - centerX) / scaleFactor,
    maxX: (bounds.maxX - centerX) / scaleFactor,
    minZ: (bounds.minZ - centerZ) / scaleFactor,
    maxZ: (bounds.maxZ - centerZ) / scaleFactor,
  };

  return {
    cityData: transformedData,
    bounds: transformedBounds,
  };
};

export const useCityQuery = (cityId?: number | null) => {
  return useQuery({
    queryKey: ["city", cityId],
    queryFn: async () => {
      if (!cityId) {
        throw new Error("No city ID provided");
      }

      const result = await readFromServer(() => getCityById(cityId));

      if (!result.success) {
        throw new Error(result.error || "Failed to fetch city data");
      }

      return transformCityData(result.data);
    },
    enabled: !!cityId, // Only run query if cityId is provided
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes (formerly cacheTime)
  });
};
