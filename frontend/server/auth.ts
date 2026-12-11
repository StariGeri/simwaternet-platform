"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthUser, AuthResponse, ValidateResponse } from "@/types/auth";
import { apiBase } from "@/server/config";

/**
 * Session cookies are marked Secure whenever the visitor reached the site over
 * HTTPS (the ingress terminates TLS and says so in X-Forwarded-Proto). Over
 * plain HTTP, as in a local compose stack, a Secure cookie would be dropped by
 * the browser and nobody could log in.
 */
function isHttps(): boolean {
  return headers().get("x-forwarded-proto")?.split(",")[0].trim() === "https";
}

function setAuthCookies(accessToken: string, refreshToken: string) {
  const cookieStore = cookies();
  const secure = isHttps();
  cookieStore.set("auth-token", accessToken, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    maxAge: 900, // 15 minutes
    path: "/",
  });
  cookieStore.set("refresh-token", refreshToken, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    maxAge: 604800, // 7 days
    path: "/",
  });
}

function clearAuthCookies() {
  const cookieStore = cookies();
  cookieStore.delete("auth-token");
  cookieStore.delete("refresh-token");
}

export async function loginAction(
  email: string,
  password: string
): Promise<AuthUser> {
  const response = await fetch(`${apiBase()}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error || "Invalid credentials");
  }

  const data: AuthResponse = await response.json();
  setAuthCookies(data.access_token, data.refresh_token);
  return data.user;
}

export async function registerAction(
  email: string,
  password: string
): Promise<AuthUser> {
  const response = await fetch(`${apiBase()}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error || "Registration failed");
  }

  const data: AuthResponse = await response.json();
  setAuthCookies(data.access_token, data.refresh_token);
  return data.user;
}

export async function logoutAction() {
  const cookieStore = cookies();
  const refreshToken = cookieStore.get("refresh-token")?.value;

  // Best-effort revoke on the backend
  if (refreshToken) {
    await fetch(`${apiBase()}/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
    }).catch(() => {});
  }

  clearAuthCookies();
  redirect("/login");
}

export async function refreshSession(): Promise<AuthUser | null> {
  const cookieStore = cookies();
  const refreshToken = cookieStore.get("refresh-token")?.value;

  if (!refreshToken) return null;

  try {
    const response = await fetch(`${apiBase()}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });

    if (!response.ok) {
      clearAuthCookies();
      return null;
    }

    const data: AuthResponse = await response.json();
    setAuthCookies(data.access_token, data.refresh_token);
    return data.user;
  } catch {
    clearAuthCookies();
    return null;
  }
}

export async function getSession(): Promise<AuthUser | null> {
  const cookieStore = cookies();
  const token = cookieStore.get("auth-token")?.value;

  if (!token) {
    // Access token missing/expired — try refresh
    return refreshSession();
  }

  try {
    const response = await fetch(`${apiBase()}/auth/validate`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!response.ok) {
      // Access token invalid — try refresh
      return refreshSession();
    }

    const data: ValidateResponse = await response.json();
    if (!data.valid) return refreshSession();

    return {
      id: data.user_id,
      email: data.email,
      role: data.role,
    };
  } catch {
    return refreshSession();
  }
}
