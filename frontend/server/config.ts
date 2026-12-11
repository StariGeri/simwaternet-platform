/**
 * Base URL of the API gateway as seen from the Next.js server, for example
 * http://gateway:8080/api inside the cluster.
 *
 * Every backend call is made by a server action, so the browser never needs
 * this address. It is read from API_URL at request time, which lets one built
 * image run in every environment. NEXT_PUBLIC_API_URL is still accepted so
 * existing local .env files keep working.
 */
export function apiBase(): string {
  const base = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL;
  if (!base) {
    throw new Error("API_URL is not set");
  }
  return base.replace(/\/+$/, "");
}
