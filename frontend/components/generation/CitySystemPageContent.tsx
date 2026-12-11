"use client";
import { useState } from "react";
import { Switch } from "@/components/ui/switch";
import { Building } from "@/types/building";
import { CitySystem } from "@/components/generation/CitySystem";
import { BuildingSheet } from "@/components/generation/BuildingSheet";
import GenerateCityModal from "@/components/generation/GenerateCityModal";
import GenerateCitySidebar from "@/components/generation/GenerateCitySidebar";
import { useCitySelectionStore } from "@/stores/city-selection-store";
import { useCanGenerate, useCanManageCity } from "@/hooks/use-role";
import { useCitiesQuery } from "@/hooks/queries/use-cities-query";

export default function WaterSystemPageContent() {
  const [showWaterPipes, setShowWaterPipes] = useState(true);
  const [showBuildings, setShowBuildings] = useState(true);
  const [selectedBuilding, setSelectedBuilding] = useState<Building | null>(
    null
  );
  const [isGenerateModalOpen, setIsGenerateModalOpen] = useState(false);
  const { selectedCityId, citySelected } = useCitySelectionStore();
  const { data: cities = [] } = useCitiesQuery();
  const canGenerate = useCanGenerate();
  // a building is edited by the city's owner or an admin, not through a share
  const canEditBuildings = useCanManageCity(cities.find((city) => city.id === selectedCityId));

  return (
    <div className="w-full h-screen relative">
      <GenerateCityModal
        setIsGenerateModalOpen={setIsGenerateModalOpen}
        isGenerateModalOpen={isGenerateModalOpen}
      />

      {/* Main Content */}
      <div className="flex h-full">
        <GenerateCitySidebar setIsGenerateModalOpen={setIsGenerateModalOpen} />

        {/* Main View */}
        <div className="flex-1 relative">
          {!citySelected ? (
            <div className="flex items-center justify-center h-full bg-muted/20">
              <div className="text-center max-w-md p-8 rounded-lg bg-background border shadow-sm">
                <h2 className="text-2xl font-bold mb-3">
                  {canGenerate ? "Select or generate a city" : "Select a city"}
                </h2>
                <p className="text-muted-foreground">
                  {canGenerate
                    ? "Pick a city from the list to see its map, or generate a new one."
                    : "Pick a city from the list to see its map."}
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* View Controls */}
              <div className="absolute top-4 right-4 z-10 flex items-center gap-4 bg-secondary/80 px-4 py-2 rounded-lg shadow-md">
                <div className="flex items-center gap-2">
                  <label htmlFor="show-pipes" className="text-sm font-medium">
                    Pipes
                  </label>
                  <Switch
                    id="show-pipes"
                    checked={showWaterPipes}
                    onCheckedChange={setShowWaterPipes}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="show-buildings"
                    className="text-sm font-medium"
                  >
                    Buildings
                  </label>
                  <Switch
                    id="show-buildings"
                    checked={showBuildings}
                    onCheckedChange={setShowBuildings}
                  />
                </div>
              </div>

              <CitySystem
                showWaterPipes={showWaterPipes}
                showBuildings={showBuildings}
                onBuildingClick={setSelectedBuilding}
                cityId={selectedCityId}
              />
            </>
          )}
        </div>
      </div>

      <BuildingSheet
        cityId={selectedCityId}
        building={selectedBuilding}
        canEdit={canEditBuildings}
        onClose={() => setSelectedBuilding(null)}
      />
    </div>
  );
}
