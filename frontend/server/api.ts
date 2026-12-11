"use server";

import { cookies } from "next/headers";
import { refreshSession } from "@/server/auth";

export async function authFetch(
  url: string,
  options: RequestInit = {}
): Promise<Response> {
  const cookieStore = cookies();
  const token = cookieStore.get("auth-token")?.value;

  const headers = new Headers(options.headers);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response = await fetch(url, {
    ...options,
    headers,
  });

  if (response.status === 401) {
    // Attempt silent refresh
    const refreshed = await refreshSession();
    if (refreshed) {
      const newToken = cookies().get("auth-token")?.value;
      if (newToken) {
        headers.set("Authorization", `Bearer ${newToken}`);
        response = await fetch(url, { ...options, headers });
      }
    }

    if (response.status === 401) {
      throw new Error("Unauthorized");
    }
  }

  return response;
}
