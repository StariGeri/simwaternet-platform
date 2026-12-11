"use client";

import { useAuthStore } from "@/stores/auth-store";
import { AuthUser } from "@/types/auth";
import { City } from "@/types/city";

/** Whether the current user may generate cities: admins and operators. */
export function useCanGenerate(): boolean {
  const { user } = useAuthStore();
  if (!user) return false;
  return user.role === "admin" || user.role === "operator";
}

/**
 * Whether a user may change a city: simulate it, edit its buildings, share or
 * delete it. Its owner may, and admins. Everyone else who sees it (a share)
 * only looks. The same rule as the city and simulation services.
 */
export function canManageCity(user: AuthUser | null, city: City | null | undefined): boolean {
  if (!user || !city) return false;
  return user.role === "admin" || (user.role === "operator" && city.owner_id === user.id);
}

export function useCanManageCity(city: City | null | undefined): boolean {
  const { user } = useAuthStore();
  return canManageCity(user, city);
}

/**
 * A city the user sees only because its owner shared it with them. Admins see
 * every city anyway, so for them nothing is "shared".
 */
export function isSharedWith(user: AuthUser | null, city: City | null | undefined): boolean {
  return !!user && !!city && user.role !== "admin" && city.owner_id !== user.id;
}

export function useIsSharedWithMe(city: City | null | undefined): boolean {
  const { user } = useAuthStore();
  return isSharedWith(user, city);
}
