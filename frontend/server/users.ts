"use server";

import { authFetch } from "@/server/api";
import { apiBase } from "@/server/config";

export interface UserEntry {
  id: number;
  email: string;
  role: string;
  created_at: string;
  updated_at: string;
}

export const getUsers = async (): Promise<UserEntry[]> => {
  const response = await authFetch(
    `${apiBase()}/users`
  );

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Failed to fetch users: ${response.status} ${body}`);
  }

  return await response.json();
};

export const changeUserRole = async (
  userId: number,
  role: string
): Promise<UserEntry> => {
  const response = await authFetch(
    `${apiBase()}/users/${userId}/role`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    }
  );

  if (!response.ok) {
    let errorMessage = "Failed to change role";
    try {
      const data = await response.json();
      if (data?.error) {
        errorMessage = data.error;
      }
    } catch {
      // keep default
    }
    throw new Error(errorMessage);
  }

  return await response.json();
};
