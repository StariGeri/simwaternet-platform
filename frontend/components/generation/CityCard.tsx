import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2, MoreHorizontal, Trash2 } from "lucide-react";
import { City } from "@/types/city";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { deleteCity } from "@/server/cities";
import { useToast } from "@/hooks/use-toast";
import { useCitySelectionStore } from "@/stores/city-selection-store";
import { useCanManageCity, useIsSharedWithMe } from "@/hooks/use-role";
import ShareCityDialog from "@/components/generation/ShareCityDialog";
import { SharedBadge } from "@/components/generation/SharedBadge";
import { cityStyleLabel, kilometres } from "@/lib/city-options";
import { formatMoment } from "@/lib/format";

interface CityCardProps {
  city: City;
  isCompact?: boolean;
}

const CityCard = ({
  city,
  isCompact = false,
}: CityCardProps) => {
  const { toast } = useToast();
  const { selectCity, selectedCityId, clearSelection } = useCitySelectionStore();
  // sharing and deleting are for its owner and admins; a share only shows it
  const canManage = useCanManageCity(city);
  const sharedWithMe = useIsSharedWithMe(city);

  const queryClient = useQueryClient();

  const { mutate, isPending } = useMutation({
    mutationFn: async (variables: { id: number }) => {
      const result = await deleteCity(variables.id);
      // thrown here, in the browser, the reason keeps its words
      if (!result.success) throw new Error(result.error);
    },

    onSuccess: () => {
      toast({
        title: "City deleted successfully",
        description: "The city was deleted successfully!",
      });
      queryClient.invalidateQueries({ queryKey: ["cities"] });
      clearSelection();
    },

    onError: (error) => {
      toast({
        title: "Error deleting city",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const isSelected = selectedCityId === city.id;
  return (
    <Card
      className={cn(
        "relative cursor-pointer transition-all hover:bg-muted border-border hover:shadow-sm",
        // the second pixel of the outline is drawn inside, so selecting moves nothing
        isSelected && "bg-primary/5 shadow-md border-blue-500 ring-1 ring-inset ring-blue-500",
        isPending && "cursor-not-allowed opacity-50"
      )}
      onClick={() => !isPending && selectCity(city.id)}
    >
      {/* Loading overlay */}
      {isPending && (
        <div className="absolute inset-0 bg-background/80 backdrop-blur-sm flex items-center justify-center z-10 rounded-lg">
          <div className="flex flex-col items-center gap-2">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            <span className="text-sm text-muted-foreground">Deleting...</span>
          </div>
        </div>
      )}
      
      <CardContent className={`p-${isCompact ? "2" : "3"}`}>
        <div className="flex flex-col gap-1">
          {/* as tall as its buttons, which a city seen through a share has none of */}
          <div className="flex min-h-7 items-center justify-between gap-2">
            {/* a long name wraps, and leaves the buttons where they are */}
            <span className={`min-w-0 break-words font-medium text-${isCompact ? "sm" : "base"}`}>
              {city.name || `City #${city.id}`}
            </span>
            <div className="flex shrink-0 items-center space-x-1">
              {/* where an owner has their buttons */}
              {sharedWithMe && <SharedBadge compact />}
              {canManage && <ShareCityDialog cityId={city.id} cityName={city.name || `City #${city.id}`} />}
              {canManage && <DropdownMenu>
                <DropdownMenuTrigger
                  asChild
                  onClick={(e: React.MouseEvent) => e.stopPropagation()}
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0"
                    aria-label={`Actions for ${city.name || `City #${city.id}`}`}
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onClick={(e) => {
                      e.stopPropagation();
                      mutate({ id: city.id });
                    }}
                    disabled={isPending}
                  >
                    {isPending ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        <span>Deleting...</span>
                      </>
                    ) : (
                      <>
                        <Trash2 className="h-4 w-4 mr-2" />
                        <span>Delete</span>
                      </>
                    )}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>}
            </div>
          </div>
          <div className="grid gap-y-1 mt-1 text-xs text-muted-foreground">
            <div>
              {cityStyleLabel(city.template)}, {kilometres(city.width)} × {kilometres(city.height)}
              {city.seed !== undefined && <>, seed {city.seed}</>}
            </div>
            <div>
              <span className="font-medium mr-1">Created:</span>
              {formatMoment(city.created_at)}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

export default CityCard;
