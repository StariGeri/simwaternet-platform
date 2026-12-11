import { APIRequestContext, expect, Page, request } from '@playwright/test';

/** The gateway, for preparing data. The tests themselves only use the browser. */
const GATEWAY_URL = process.env.GATEWAY_URL ?? 'http://localhost:18080';
const ADMIN = { email: process.env.ADMIN_EMAIL ?? 'admin@simiem.local', password: process.env.ADMIN_PASSWORD ?? 'admin123' };
const PASSWORD = 'correct-horse-battery';

export interface Account {
  email: string;
  password: string;
  token: string;
}

const unique = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function api(): Promise<APIRequestContext> {
  return request.newContext({ baseURL: GATEWAY_URL });
}

async function login(ctx: APIRequestContext, email: string, password: string): Promise<{ token: string; id: number }> {
  const response = await ctx.post('/api/auth/login', { data: { email, password } });
  expect(response.ok(), `login as ${email}`).toBeTruthy();
  const body = await response.json();
  return { token: body.access_token, id: body.user.id };
}

/** Register an account and, for an operator, have the admin promote it. */
export async function createAccount(role: 'operator' | 'viewer'): Promise<Account> {
  const ctx = await api();
  const email = `${unique(role)}@e2e.test`;
  const registered = await ctx.post('/api/auth/register', { data: { email, password: PASSWORD } });
  expect(registered.status()).toBe(201);
  const { id } = (await registered.json()).user;

  if (role === 'operator') {
    const admin = await login(ctx, ADMIN.email, ADMIN.password);
    const promoted = await ctx.patch(`/api/users/${id}/role`, {
      data: { role },
      headers: { Authorization: `Bearer ${admin.token}` },
    });
    expect(promoted.ok()).toBeTruthy();
  }

  // the role is part of the token, so log in after the promotion
  const { token } = await login(ctx, email, PASSWORD);
  await ctx.dispose();
  return { email, password: PASSWORD, token };
}

export interface City {
  id: number;
  name: string;
}

async function finishedJob(ctx: APIRequestContext, headers: Record<string, string>, jobId: string) {
  let finished: { city_id: number } | null = null;
  await expect(async () => {
    const job = await (await ctx.get(`/api/simulation/jobs/${jobId}`, { headers })).json();
    expect(job.status).toBe('finished');
    finished = job;
  }).toPass({ timeout: 120_000 });
  return finished!;
}

/** Generate a city from a fixed seed and wait until it exists. */
export async function generateCity(owner: Account, sharedWith: Account[] = []): Promise<City> {
  const ctx = await api();
  const headers = { Authorization: `Bearer ${owner.token}` };
  const name = unique('Harbour Town');

  const submitted = await ctx.post('/api/cities/generate', { data: { name, seed: 963 }, headers });
  expect(submitted.status()).toBe(202);
  const { city_id: id } = await finishedJob(ctx, headers, (await submitted.json()).job_id);

  for (const account of sharedWith) {
    const shared = await ctx.post(`/api/cities/${id}/shares`, { data: { email: account.email }, headers });
    expect(shared.status()).toBe(201);
  }
  await ctx.dispose();
  return { id, name };
}

/** Like generateCity, for the tests that only need the name. */
export const createCity = async (owner: Account, sharedWith: Account[] = []) =>
  (await generateCity(owner, sharedWith)).name;

/** Run a simulation to the end and return its summary, as the API gives it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function simulate(owner: Account, city: City, params: Record<string, unknown>): Promise<any> {
  const ctx = await api();
  const headers = { Authorization: `Bearer ${owner.token}` };
  const submitted = await ctx.post('/api/simulation/jobs/simulate', { data: { city_id: city.id, ...params }, headers });
  expect(submitted.status()).toBe(202);
  const { job_id: jobId } = await submitted.json();
  await finishedJob(ctx, headers, jobId);

  const summary = await ctx.get(`/api/simulation/jobs/${jobId}/summary`, { headers });
  expect(summary.ok()).toBeTruthy();
  const body = await summary.json();
  await ctx.dispose();
  return body;
}

export async function signIn(page: Page, account: Account) {
  await page.goto('/login');
  await page.locator('input[type="email"]').fill(account.email);
  await page.locator('input[type="password"]').fill(account.password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
}

/** Open the simulation page and pick a city. */
export async function openCity(page: Page, cityName: string) {
  await page.goto('/simulation');
  await page.getByRole('combobox').first().click();
  await page.getByRole('option', { name: cityName }).click();
  await expect(page.getByText('Simulation Runs')).toBeVisible();
}

export const runList = (page: Page) => page.getByRole('list', { name: 'Simulation runs' });
