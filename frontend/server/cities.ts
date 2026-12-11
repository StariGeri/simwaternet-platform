"use server";

import { City, GenerationJob, NewCity } from "@/types/city";
import { Building } from "@/types/building";
import { authFetch } from "@/server/api";
import { apiBase } from "@/server/config";

type Failure = { success: false; error: string; statusCode: number };
type Result<T> = { success: true; data: T } | Failure;

/** A reason as a sentence: the services answer in lower case, without a full stop. */
const sentence = (reason: string) => {
  const text = reason.trim();
  const capital = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?]$/.test(capital) ? capital : `${capital}.`;
};

/**
 * Why a request was refused, for the person who made it. The actions that
 * change a city return this instead of throwing, because a production build
 * replaces the message of an error thrown here with a placeholder before it
 * reaches the browser. The city service answers 403 or 404 to anyone who is
 * not the city's owner or an admin; `notYours` says that in words.
 */
const refused = async (response: Response, notYours: string): Promise<Failure> => {
  if (response.status === 403 || response.status === 404) {
    return { success: false, error: notYours, statusCode: response.status };
  }
  const body = await response.json().catch(() => null);
  const reason =
    typeof body?.error === "string" && body.error
      ? sentence(body.error)
      : `The request failed with status ${response.status}.`;
  return { success: false, error: reason, statusCode: response.status };
};

const unreachable = (error: unknown): Failure => ({
  success: false,
  error: error instanceof Error ? sentence(error.message) : "The server could not be reached.",
  statusCode: 500,
});

/**
 * Ask for a new city. This returns as soon as the job is accepted. Generating
 * takes from a second to a few minutes depending on style and size, so the
 * caller follows the job (getGenerationJob) instead of holding a request open.
 */
export const submitCityGeneration = async (city: NewCity): Promise<Result<GenerationJob>> => {
  try {
    const response = await authFetch(`${apiBase()}/cities/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: city.name.trim(),
        template: city.template,
        width: city.size,
        height: city.size,
        ...(city.seed === undefined ? {} : { seed: city.seed }),
      }),
    });

    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const reason = typeof body?.error === "string" ? body.error : `status ${response.status}`;
      return { success: false, error: reason, statusCode: response.status };
    }
    return { success: true, data: await response.json() };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "An unknown error occurred",
      statusCode: 500,
    };
  }
};

/**
 * Get all cities from the database
 */
export const getCities = async (): Promise<City[]> => {
  const response = await authFetch(
    `${apiBase()}/cities/list`
  );

  if (!response.ok) {
    throw new Error("Failed to fetch cities");
  }

  return await response.json();
};

/**
 * Get a city by ID
 */
export const getCityById = async (id: number) => {
  try {
    const response = await authFetch(
      `${apiBase()}/cities/${id}`
    );

    if (!response.ok) {
      return {
        success: false,
        error: `Failed to fetch city data: ${response.status}`,
        statusCode: response.status,
      };
    }

    const data = await response.json();
    return { success: true, data };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'An unknown error occurred',
      statusCode: 500,
    };
  }
};

/** Delete a city, with its simulations. Its owner and admins may. */
export const deleteCity = async (id: number): Promise<Result<null>> => {
  try {
    const response = await authFetch(`${apiBase()}/cities/${id}`, { method: "DELETE" });
    if (!response.ok) return refused(response, "Only the city's owner and admins can delete it.");
    return { success: true, data: null };
  } catch (error) {
    return unreachable(error);
  }
};

// --- Sharing ---

export interface ShareEntry {
  user_id: number;
  email: string;
}

export const getCityShares = async (cityId: number): Promise<Result<ShareEntry[]>> => {
  try {
    const response = await authFetch(`${apiBase()}/cities/${cityId}/shares`);
    if (!response.ok) return refused(response, "Only the city's owner and admins can see whom it is shared with.");
    return { success: true, data: await response.json() };
  } catch (error) {
    return unreachable(error);
  }
};

export const shareCity = async (cityId: number, email: string): Promise<Result<ShareEntry>> => {
  try {
    const response = await authFetch(`${apiBase()}/cities/${cityId}/shares`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    if (!response.ok) return refused(response, "Only the city's owner and admins can share it.");
    return { success: true, data: await response.json() };
  } catch (error) {
    return unreachable(error);
  }
};

export const unshareCity = async (cityId: number, userId: number): Promise<Result<null>> => {
  try {
    const response = await authFetch(`${apiBase()}/cities/${cityId}/shares/${userId}`, { method: "DELETE" });
    if (!response.ok) return refused(response, "Only the city's owner and admins can change whom it is shared with.");
    return { success: true, data: null };
  } catch (error) {
    return unreachable(error);
  }
};

export const updateCityBuilding = async (
  cityId: number,
  buildingId: number,
  payload: { area: number }
): Promise<Result<Building>> => {
  try {
    const response = await authFetch(`${apiBase()}/cities/${cityId}/buildings/${buildingId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) return refused(response, "Only the city's owner and admins can change its buildings.");
    return { success: true, data: await response.json() };
  } catch (error) {
    return unreachable(error);
  }
};
