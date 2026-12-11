"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { updateCityBuilding } from "@/server/cities";
import { buildingTypeLabel } from "@/lib/building-colors";
import { Building } from "@/types/building";

interface BuildingSheetProps {
  cityId: number | null;
  building: Building | null;
  /** Only the owner of a city and admins may change its buildings. */
  canEdit: boolean;
  onClose: () => void;
}

const squareMetres = (area: number) => `${area.toLocaleString("en-GB", { maximumFractionDigits: 1 })} m²`;

/** The details of one building of a city, and the one thing about it that can be changed. */
export function BuildingSheet({ cityId, building, canEdit, onClose }: BuildingSheetProps) {
  const queryClient = useQueryClient();
  const [area, setArea] = useState<number | undefined>(undefined);
  const [draft, setDraft] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setArea(building?.area);
    setIsEditing(false);
    setIsSaving(false);
    setError(null);
  }, [building]);

  const save = async () => {
    if (!cityId || !building) return;
    const value = Number(draft);
    if (draft.trim() === "" || !Number.isFinite(value) || value <= 0) {
      setError("The floor area is a number greater than 0.");
      return;
    }

    setIsSaving(true);
    setError(null);
    const result = await updateCityBuilding(cityId, building.id, { area: value });
    if (result.success) {
      setArea(result.data.area);
      setIsEditing(false);
      // the city on screen and the simulation page both read buildings from here
      await queryClient.invalidateQueries({ queryKey: ["city", cityId] });
    } else {
      setError(result.error);
    }
    setIsSaving(false);
  };

  return (
    <Sheet open={!!building} onOpenChange={(open) => !open && onClose()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Building #{building?.id}</SheetTitle>
          <SheetDescription>
            The simulation takes the water demand of a building from its floor area.
          </SheetDescription>
        </SheetHeader>
        {building && (
          <div className="mt-6 space-y-4">
            <dl className="grid gap-3 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Type</dt>
                <dd className="font-medium text-right">{buildingTypeLabel(building.building_type)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Floor area</dt>
                <dd className="font-medium text-right">{area !== undefined ? squareMetres(area) : "Not set"}</dd>
              </div>
            </dl>

            {canEdit && !isEditing && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setDraft(area !== undefined ? String(area) : "");
                  setError(null);
                  setIsEditing(true);
                }}
              >
                Change floor area
              </Button>
            )}

            {isEditing && (
              <form
                className="grid gap-3 rounded-md border p-3"
                // the message below the field says what is wrong, in the words of this page
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  void save();
                }}
              >
                <div className="grid gap-1.5">
                  <Label htmlFor="building-area">Floor area (m²)</Label>
                  <Input
                    id="building-area"
                    type="number"
                    min="1"
                    step="0.1"
                    autoFocus
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    disabled={isSaving}
                  />
                  <p className="text-xs text-muted-foreground">
                    Simulations started from now on use the new area. Earlier results stay as they are.
                  </p>
                </div>
                {error && <p className="text-sm text-destructive">{error}</p>}
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" size="sm" disabled={isSaving} onClick={() => setIsEditing(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={isSaving}>
                    {isSaving ? "Saving..." : "Save"}
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
