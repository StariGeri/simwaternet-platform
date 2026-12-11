import { useMemo } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import CityCard from "./CityCard";
import { GenerationCard } from "./GenerationCard";
import { isGeneration, useJobStore } from "@/stores/job-store";
import { useCitiesQuery } from "@/hooks/queries/use-cities-query";
import { City } from "@/types/city";
import { useCanGenerate } from "@/hooks/use-role";

interface CityListProps {
  setIsGenerateModalOpen?: (isOpen: boolean) => void;
  isCompact?: boolean;
}

const CityListSkeleton = () => {
  return (
    <div className="space-y-3">
      {[1, 2, 3].map((i) => (
        <Card key={i} className="border-border">
          <CardContent className="p-3">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <Skeleton className="h-5 w-32" />
              </div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1 mt-1">
                <div className="flex items-center">
                  <Skeleton className="h-3 w-24" />
                </div>
                <div className="flex items-center">
                  <Skeleton className="h-3 w-20" />
                </div>
                <div className="flex items-center col-span-2">
                  <Skeleton className="h-3 w-48" />
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
};

const CityList = ({
  setIsGenerateModalOpen,
  isCompact = false,
}: CityListProps) => {
  
  const { data: cities = [], isLoading, error } = useCitiesQuery();
  const canGenerate = useCanGenerate();
  // cities being generated stand where they will be, at the top
  const jobs = useJobStore((state) => state.jobs);
  const generations = useMemo(() => jobs.filter(isGeneration), [jobs]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-medium">Cities</h3>
      </div>

      {error && (
        <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-2 rounded mb-2 text-sm">
          {error.message}
        </div>
      )}

      {isLoading && <CityListSkeleton />}

      {!isLoading && cities.length === 0 && generations.length === 0 && (
        <div className="flex flex-col items-center justify-center py-8 text-center">
          {canGenerate ? (
            <>
              <p className="text-muted-foreground mb-2">No cities generated yet</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsGenerateModalOpen?.(true)}
              >
                Generate Your First City
              </Button>
            </>
          ) : (
            <p className="text-muted-foreground">
              No city has been shared with you yet. Ask its owner to share one.
            </p>
          )}
        </div>
      )}

      {!isLoading && (cities.length > 0 || generations.length > 0) && (
        <ScrollArea
          className={
            isCompact ? "h-[calc(100vh-280px)]" : "h-[calc(100vh-180px)]"
          }
        >
          <div className={`space-y-${isCompact ? "2" : "3"}`}>
            {/* newest first, like the cities */}
            {[...generations].reverse().map((job) => (
              <GenerationCard key={job.job_id} job={job} />
            ))}
            {cities.map((city: City) => (
              <CityCard
                key={city.id}
                city={city}
                isCompact={isCompact}
              />
            ))}
          </div>
        </ScrollArea>
      )}
    </div>
  );
};

export default CityList;
