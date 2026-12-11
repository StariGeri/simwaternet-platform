import { expect, Request, test } from '@playwright/test';
import { Account, createAccount, createCity, openCity, runList, signIn } from './support';

/**
 * The main journey through the product, in a real browser against the
 * deployed frontend: an operator simulates their city, and a viewer the city
 * is shared with looks at the result.
 */
test.describe.configure({ mode: 'serial' });

let owner: Account;
let viewer: Account;
let cityName: string;

test.beforeAll(async () => {
  owner = await createAccount('operator');
  viewer = await createAccount('viewer');
  cityName = await createCity(owner, [viewer]);
});

test('a visitor without a session is sent to the login page', async ({ page }) => {
  await page.goto('/simulation');
  await expect(page).toHaveURL(/\/login$/);
});

test('the owner runs a simulation over several days and plays it back', async ({ page }) => {
  await signIn(page, owner);
  await openCity(page, cityName);
  await expect(page.getByText('No simulations yet. Pick a period above to run the first one.')).toBeVisible();

  // a period of two consecutive days, with 5 injected anomalies
  await page.locator('#date').click();
  const days = page.locator('[role="gridcell"] button:not([disabled])');
  await days.nth(8).click();
  await days.nth(9).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Advanced Options/ }).click();
  await page.locator('#random-anomalies').fill('5');
  await page.getByRole('button', { name: 'Start Simulation' }).click();

  // the job is queued and followed, the page does not block on it: it shows
  // how far the run has got, and the address names it
  const status = page.getByRole('status');
  await expect(status).toBeVisible();
  await expect(status.getByRole('progressbar')).toBeVisible();
  await expect(page).toHaveURL(/\/simulation\?city=\d+&run=[0-9a-f-]{36}$/);
  await expect(runList(page).getByRole('button')).toHaveCount(1);

  // finished: the network is drawn and the controls appear
  await expect(page.getByText('Component Search')).toBeVisible({ timeout: 120_000 });
  await expect(page.getByText('Simulation completed', { exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);

  // both days can be reached
  const controls = page.locator('#date-select');
  const firstDay = (await controls.innerText()).trim();
  await page.getByRole('button', { name: 'Jump to end' }).click();
  await expect(controls).not.toHaveText(firstDay);
  await expect(page.getByRole('button', { name: 'Next hour' })).toBeDisabled();
  await page.getByRole('button', { name: 'Jump to start' }).click();
  await expect(controls).toHaveText(firstDay);

  // every component can be inspected, with the values of the current hour
  await page.getByRole('combobox').filter({ hasText: 'Search components' }).click();
  await page.getByPlaceholder('Search by ID...').fill('PIP');
  await page.getByRole('option').first().click();
  await expect(page.getByRole('heading', { name: 'Pipe Details' })).toBeVisible();
  await expect(page.getByText(/^PIP-\d{6}$/).first()).toBeVisible();
  await expect(page.getByText('Flow & Pressure Data')).toBeVisible();

  // the run is listed as finished, with what it was asked to do
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Expand simulation runs' }).click();
  const run = runList(page).getByRole('button').first();
  await expect(run).toContainText('Finished');
  await expect(run).toContainText('5 anomalies');
  await expect(run).toHaveAttribute('aria-current', 'true');
});

test('a viewer the city is shared with opens the run but cannot start one', async ({ page }) => {
  await signIn(page, viewer);

  // read-only: the cities to look at (cities.spec.ts), no users to manage
  await expect(page.getByRole('link', { name: 'Simulation', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Cities', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Users', exact: true })).toHaveCount(0);

  await openCity(page, cityName);
  // the page says why there is no way to start a run
  await expect(page.getByText('Shared with you: you can open its runs. Only its owner starts new ones.')).toBeVisible();
  await expect(page.getByText('Simulation Period')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start Simulation' })).toHaveCount(0);

  // the owner's run is there and opens
  await expect(runList(page).getByRole('button')).toHaveCount(1);
  await runList(page).getByRole('button').first().click();
  await expect(page.getByText('Component Search')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Jump to end' })).toBeEnabled();
});

test('a run goes on while its owner looks elsewhere, and its end is told on any page', async ({ page }) => {
  await signIn(page, owner);
  await openCity(page, cityName);

  // five days: long enough to look at something else meanwhile
  await page.locator('#date').click();
  const days = page.locator('[role="gridcell"] button:not([disabled])');
  await days.nth(15).click();
  await days.nth(19).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Start Simulation' }).click();

  // how far it has got: the day and hour being computed, and the share done
  const status = page.getByRole('status');
  await expect(status).toContainText(/Day [1-5] of 5, \d\d:00 · \d+%/, { timeout: 60_000 });
  const ownRun = new URL(page.url()).searchParams.get('run')!;
  const row = runList(page).getByRole('button').first();
  await expect(row).toContainText(/Running \d+%/);
  await expect(row.getByRole('progressbar')).toHaveAttribute('aria-valuenow', /\d+/);

  // nothing is locked meanwhile: an earlier run opens and plays
  await runList(page).getByRole('button').last().click();
  await expect(page.getByText('Component Search')).toBeVisible({ timeout: 60_000 });
  await expect(page).not.toHaveURL(new RegExp(ownRun));
  // the cards fold away when a run is shown
  await page.getByRole('button', { name: 'Expand simulation runs' }).click();
  await expect(row).toContainText(/Running \d+%|Saving/);

  // on another page, the menu marks it, and the end of it is told there
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Simulation: a simulation is running' })).toBeVisible();
  const done = page.locator('li', { hasText: 'Simulation completed' });
  await expect(done).toContainText(`${cityName},`, { timeout: 180_000 });
  await expect(page.getByRole('link', { name: 'Simulation', exact: true })).toBeVisible();

  // and leads to it
  await done.getByRole('button', { name: 'Open' }).click();
  await expect(page).toHaveURL(new RegExp(`/simulation\\?city=\\d+&run=${ownRun}$`));
  await expect(page.getByText('Component Search')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Expand simulation runs' }).click();
  await expect(runList(page).getByRole('button', { name: /Finished/ }).first()).toHaveAttribute('aria-current', 'true');
});

/**
 * The request with which the page asks for the state of the run it follows: a
 * call of a server function with the id of the run as its only argument.
 */
const asksForTheStateOfARun = (request: Request) =>
  isServerFunctionCall(request) && /^\["[0-9a-f-]{36}"\]$/.test(request.postData() ?? '');

/** The call that loads one day of a run: the run and the date. */
const loadsADay = (request: Request) =>
  isServerFunctionCall(request) &&
  /^\["[0-9a-f-]{36}","\d{4}-\d{2}-\d{2}"\]$/.test(request.postData() ?? '');

/** A call of a server function: how the page asks the server for anything. */
const isServerFunctionCall = (request: Request) =>
  request.method() === 'POST' && request.headers()['next-action'] !== undefined;

/** The call that starts a run: the city and the period to simulate. */
const startsARun = (request: Request) =>
  isServerFunctionCall(request) && (request.postData() ?? '').includes('"startDate"');

test('what the page waited for when its address changed is asked for again', async ({ page }) => {
  // Server function calls go one at a time, and Next.js drops the calls that
  // wait behind another when the page's address changes: they never answer.
  // Here a call is held back until the address has changed, so that the calls
  // behind it are dropped every time.
  await signIn(page, owner);
  await openCity(page, cityName);

  let holding: ((request: Request) => boolean) | null = null;
  const held: Array<() => void> = [];
  const release = () => {
    holding = null;
    held.splice(0).forEach((go) => go());
  };
  await page.route(/\/simulation(\?.*)?$/, async (route) => {
    const request = route.request();
    if (holding?.(request)) await new Promise<void>((go) => held.push(go));
    // from the moment the run is accepted, everything the page asks is held
    if (startsARun(request)) holding = isServerFunctionCall;
    await route.fallback();
  });

  await page.locator('#date').click();
  const days = page.locator('[role="gridcell"] button:not([disabled])');
  await days.nth(21).click();
  await days.nth(25).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Start Simulation' }).click();

  // the address names the new run while the page's requests are held
  await expect(page).toHaveURL(/&run=[0-9a-f-]{36}$/);
  const ownRun = new URL(page.url()).searchParams.get('run')!;
  release();
  // the run is listed at once, waiting for a worker if all are busy
  const row = runList(page).getByRole('button').first();
  await expect(row).toContainText(/Queued|Running|Saving/, { timeout: 5_000 });

  // Another run is opened, and the page's call for its first day is held. The
  // follower of every page asks for the state of the new run meanwhile, and
  // its call waits behind the held one inside the page, unsent. Then the new
  // run is opened again: the address changes, and that call is dropped.
  holding = loadsADay;
  await runList(page).getByRole('button').last().click();
  await expect(page).not.toHaveURL(new RegExp(ownRun));
  await expect.poll(() => held.length, { timeout: 10_000 }).toBe(1);
  // longer than the interval of the follower's polls
  await page.waitForTimeout(2_000);
  await row.click();
  await expect(page).toHaveURL(new RegExp(ownRun));
  release();

  // the run is still followed, and its end is told on this page
  const done = page.locator('li', { hasText: 'Simulation completed' });
  await expect(done).toContainText(`${cityName},`, { timeout: 180_000 });
});

test('a run is followed through a moment without contact to the server', async ({ page }) => {
  await signIn(page, owner);
  await openCity(page, cityName);

  // The first requests for the state of the run never arrive, as when a
  // service is being replaced. The run itself is not affected by that.
  const LOST = 4;
  let lost = 0;
  // the page's address carries the city and the run it shows
  await page.route(/\/simulation(\?.*)?$/, async (route) => {
    if (asksForTheStateOfARun(route.request()) && lost < LOST) {
      lost += 1;
      await route.abort('connectionfailed');
      return;
    }
    await route.fallback();
  });

  await page.locator('#date').click();
  const days = page.locator('[role="gridcell"] button:not([disabled])');
  await days.nth(8).click();
  await days.nth(9).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Start Simulation' }).click();
  await expect(page.getByRole('status')).toBeVisible();

  // the page keeps asking, and says nothing of a failure meanwhile
  await expect.poll(() => lost, { timeout: 30_000 }).toBe(LOST);
  await expect(page.getByText('Simulation Error')).toHaveCount(0);

  // and shows the run when it has finished
  await expect(page.getByText('Simulation completed', { exact: true })).toBeVisible({ timeout: 120_000 });
  await expect(page.getByText('Component Search')).toBeVisible();
  await expect(page.getByText('Simulation Error')).toHaveCount(0);
});

test('a day whose answer breaks off on the way is asked for again', async ({ page }) => {
  await signIn(page, owner);
  await openCity(page, cityName);

  // The answer with the results of the first day breaks off, as when the
  // frontend that sends it is replaced meanwhile. Results are large, so of
  // all the answers they are the likeliest to be under way at that moment.
  let broken = 0;
  await page.route(/\/simulation(\?.*)?$/, async (route) => {
    if (loadsADay(route.request()) && broken < 1) {
      broken += 1;
      await route.abort('connectionreset');
      return;
    }
    await route.fallback();
  });

  await runList(page).getByRole('button').last().click();
  await expect(page.getByText('Component Search')).toBeVisible({ timeout: 30_000 });
  expect(broken).toBe(1);
  await expect(page.getByText('Simulation Error')).toHaveCount(0);
});
