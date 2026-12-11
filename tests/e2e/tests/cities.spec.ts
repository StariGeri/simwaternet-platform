import { expect, Page, test } from '@playwright/test';
import { Account, City, createAccount, generateCity, signIn, simulate } from './support';

/**
 * Generating a city and reading the results of a simulation, in a real
 * browser. What the pages show is compared with what the API says.
 */
test.describe.configure({ mode: 'serial' });

/** The card of a city that is being generated. */
const generating = (page: Page, name: string) => page.locator('div.border-dashed', { hasText: name });

const number = (value: number, decimals = 0) =>
  value.toLocaleString('en-GB', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

test.describe('generating a city', () => {
  let operator: Account;
  const name = `Old Quarter ${Date.now().toString(36)}`;

  test.beforeAll(async () => {
    operator = await createAccount('operator');
  });

  test('an operator generates a city in a chosen style, size and seed', async ({ page }) => {
    await signIn(page, operator);
    await page.goto('/cities');
    await page.getByRole('button', { name: 'Generate Your First City' }).click();

    const dialog = page.getByRole('dialog', { name: 'Generate a city' });
    await dialog.getByLabel('Name').fill(name);
    await dialog.getByRole('radio', { name: /Historic/ }).click();
    await dialog.getByRole('radio', { name: /Medium/ }).click();
    await dialog.getByLabel(/Seed/).fill('7');
    await dialog.getByRole('button', { name: 'Generate city' }).click();

    // accepted: the dialog closes at once, and the city is listed as being generated
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(`Generating "${name}"`, { exact: true })).toBeVisible();
    const pending = generating(page, name);
    await expect(pending).toContainText('Historic, 1.5 km × 1.5 km, seed 7');
    await expect(pending.getByRole('status')).toHaveText(/Queued|Generating/);
    await expect(pending).toContainText(/\d:\d\d$/);
    // the menu marks it on the way to the list, from every page
    await expect(page.getByRole('link', { name: 'Cities: a city is being generated' })).toBeVisible();

    await expect(page.getByText('City generated', { exact: true })).toBeVisible({ timeout: 120_000 });
    await expect(pending).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Cities', exact: true })).toBeVisible();

    // the new city is selected, as no other was, and listed with what it was made from
    const card = page.locator('div.cursor-pointer', { hasText: name });
    await expect(card).toContainText('Historic, 1.5 km × 1.5 km, seed 7');
    await expect(card).toHaveClass(/border-blue-500/);
    await expect(page.locator('canvas').first()).toBeVisible();
  });

  test('a name that is taken is refused at the field, and the form stays', async ({ page }) => {
    await signIn(page, operator);
    await page.goto('/cities');
    await page.getByRole('button', { name: 'Generate New City' }).click();

    const dialog = page.getByRole('dialog', { name: 'Generate a city' });
    await dialog.getByLabel('Name').fill(name);
    await dialog.getByRole('radio', { name: /Mountain/ }).click();
    await dialog.getByRole('button', { name: 'Generate city' }).click();

    await expect(dialog.getByText('A city with this name already exists')).toBeVisible();
    await expect(dialog.getByRole('radio', { name: /Mountain/ })).toBeChecked();
    await expect(dialog.getByRole('button', { name: 'Generate city' })).toBeEnabled();
  });

  test('a seed that is not a number is caught before anything is sent', async ({ page }) => {
    await signIn(page, operator);
    await page.goto('/cities');
    await page.getByRole('button', { name: 'Generate New City' }).click();

    const dialog = page.getByRole('dialog', { name: 'Generate a city' });
    await dialog.getByLabel('Name').fill(`${name} again`);
    await dialog.getByLabel(/Seed/).fill('seven');
    await dialog.getByRole('button', { name: 'Generate city' }).click();
    await expect(dialog.getByText('A whole number, or empty for a random city')).toBeVisible();
  });

  test('a generation goes on when the page is left, and is told of on any page', async ({ page }) => {
    // The generation takes about 20 s on a laptop, but anywhere from one to
    // over three minutes on the two cores of a CI runner that also holds a
    // whole cluster.
    test.setTimeout(420_000);
    const slow = `Metropolis ${Date.now().toString(36)}`;
    await signIn(page, operator);
    await page.goto('/cities');
    await page.getByRole('button', { name: 'Generate New City' }).click();

    const dialog = page.getByRole('dialog', { name: 'Generate a city' });
    await dialog.getByLabel('Name').fill(slow);
    // the densest style, at a size that takes long enough to leave the page meanwhile (about 20 s)
    await dialog.getByRole('radio', { name: /Metropolis/ }).click();
    await dialog.getByRole('radio', { name: /Medium/ }).click();
    await dialog.getByRole('button', { name: 'Generate city' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(generating(page, slow)).toBeVisible();

    // a reload forgets everything the page knew: the server still knows the job
    await page.reload();
    await expect(generating(page, slow)).toContainText('Metropolis, 1.5 km × 1.5 km, random seed');
    await expect(generating(page, slow).getByRole('status')).toHaveText(/Queued|Generating/);

    // on another page, the menu marks it, and the end of it is told there
    await page.getByRole('link', { name: 'Simulation', exact: true }).click();
    await expect(page).toHaveURL(/\/simulation$/);
    await expect(page.getByRole('link', { name: 'Cities: a city is being generated' })).toBeVisible();
    const ready = page.locator('li', { hasText: 'City generated' });
    await expect(ready).toContainText(`"${slow}" is ready.`, { timeout: 360_000 });

    await ready.getByRole('button', { name: 'Open' }).click();
    await expect(page).toHaveURL(/\/cities$/);
    await expect(page.locator('div.cursor-pointer', { hasText: slow })).toHaveClass(/border-blue-500/);
    await expect(page.locator('canvas').first()).toBeVisible();
  });
});

test.describe('the cities page', () => {
  let owner: Account;
  let viewer: Account;
  let operator: Account;
  let shared: City;
  let own: City;

  const card = (page: Page, city: City) => page.locator('div.cursor-pointer', { hasText: city.name });

  test.beforeAll(async () => {
    [owner, viewer, operator] = await Promise.all([createAccount('operator'), createAccount('viewer'), createAccount('operator')]);
    shared = await generateCity(owner, [viewer, operator]);
    own = await generateCity(operator);
  });

  test('a viewer opens the map of a city shared with them, with nothing to change it', async ({ page }) => {
    await signIn(page, viewer);
    await page.getByRole('link', { name: 'Cities', exact: true }).click();
    await expect(page).toHaveURL(/\/cities$/);
    await expect(page.getByRole('heading', { name: 'Select a city' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Generate New City' })).toHaveCount(0);

    await expect(card(page, shared)).toContainText('Shared with you');
    await expect(card(page, shared).getByRole('button', { name: `Share ${shared.name}` })).toHaveCount(0);
    await expect(card(page, shared).getByRole('button', { name: `Actions for ${shared.name}` })).toHaveCount(0);

    await card(page, shared).click();
    await expect(page.locator('canvas').first()).toBeVisible();

    // the dashboard marks it too
    await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'City' })).toContainText(shared.name);
    await expect(page.locator('p', { hasText: `${shared.name}: Town` })).toContainText('Shared with you');
  });

  test('an operator changes only their own cities, and looks at one shared with them', async ({ page }) => {
    await signIn(page, operator);
    await page.goto('/cities');
    await expect(page.getByRole('button', { name: 'Generate New City' })).toBeVisible();

    await expect(card(page, own).getByRole('button', { name: `Share ${own.name}` })).toBeVisible();
    await expect(card(page, own).getByRole('button', { name: `Actions for ${own.name}` })).toBeVisible();
    await expect(card(page, own)).not.toContainText('Shared with you');

    // sharing, deleting and editing it are for its owner: the services refuse anyone else
    await expect(card(page, shared)).toContainText('Shared with you');
    await expect(card(page, shared).getByRole('button', { name: `Share ${shared.name}` })).toHaveCount(0);
    await expect(card(page, shared).getByRole('button', { name: `Actions for ${shared.name}` })).toHaveCount(0);
  });

  test('an owner who shares with an address no account has is told so', async ({ page }) => {
    await signIn(page, operator);
    await page.goto('/cities');
    await card(page, own).getByRole('button', { name: `Share ${own.name}` }).click();

    const dialog = page.getByRole('dialog', { name: `Share "${own.name}"` });
    await dialog.getByPlaceholder('Enter email address').fill('nobody@e2e.test');
    await dialog.getByRole('button', { name: 'Share', exact: true }).click();
    // the reason the service gave, not the placeholder a production build puts in place of an error;
    // exact, as the toast's screen-reader announcement holds the same text for a moment
    await expect(page.getByText('Failed to share', { exact: true })).toBeVisible();
    await expect(page.getByText('No account has the email address nobody@e2e.test.', { exact: true })).toBeVisible();
  });

  test('the earlier address of the page still leads to it', async ({ page }) => {
    await signIn(page, viewer);
    await page.goto('/generate');
    await expect(page).toHaveURL(/\/cities$/);
  });
});

test.describe('the dashboard', () => {
  let owner: Account;
  let city: City;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let summary: any;

  test.beforeAll(async () => {
    owner = await createAccount('operator');
    city = await generateCity(owner);
  });

  test('a city that was never simulated says so and points to the simulations', async ({ page }) => {
    await signIn(page, owner);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'City' })).toContainText(city.name);
    await expect(page.getByRole('heading', { name: 'No simulation yet' })).toBeVisible();
    await page.getByRole('link', { name: 'Go to simulations' }).click();
    // at this city, ready for its first simulation
    await expect(page).toHaveURL(new RegExp(`/simulation\\?city=${city.id}$`));
    await expect(page.getByRole('combobox').first()).toHaveText(city.name);
    await expect(page.getByRole('button', { name: 'Start Simulation' })).toBeVisible();
  });

  test('the figures are those of the newest simulation', async ({ page }) => {
    await simulate(owner, city, { start_date: '2026-03-02', end_date: '2026-03-02' });
    summary = await simulate(owner, city, { start_date: '2026-03-06', end_date: '2026-03-07', random_anomalies: 12 });

    await signIn(page, owner);
    await page.goto('/');
    await expect(page.getByRole('combobox', { name: 'Simulation' })).toContainText('6 Mar 2026 - 7 Mar 2026');

    const tile = (label: string) => page.locator('div.rounded-xl', { hasText: label }).filter({ has: page.locator('p.text-2xl') }).last();
    await expect(tile('Water delivered')).toContainText(`${number(summary.totals.water_delivered_m3, 1)}m³`);
    await expect(tile('Water delivered')).toContainText(`Over 2 days, to ${summary.network.buildings} buildings`);
    await expect(tile('Peak demand')).toContainText(number(summary.totals.peak_consumption_kg_per_s, 2));
    await expect(tile('Mean pressure')).toContainText(number(summary.totals.mean_pressure_bar, 3));
    await expect(tile('Components with an anomaly')).toContainText(number(summary.anomalies.total));
    expect(summary.anomalies.total).toBeGreaterThanOrEqual(12);

    // the run and the network it ran on
    await expect(page.locator('dd', { hasText: '6 Mar 2026 - 7 Mar 2026' })).toBeVisible();
    await expect(page.getByText(`${number(summary.network.pipes)}, ${number(summary.network.pipe_length_km, 1)} km`)).toBeVisible();
  });

  test('a chart reads out the hour under the pointer and has its values as a table', async ({ page }) => {
    await signIn(page, owner);
    await page.goto('/');

    const demand = page.locator('div.rounded-xl', { has: page.getByText('Water demand', { exact: true }) }).last();
    const chart = demand.getByRole('img', { name: /^Water demand/ });
    await expect(chart.locator('svg path').first()).toBeVisible();

    // the first hour is under the left end of the plot
    const box = (await chart.boundingBox())!;
    await page.mouse.move(box.x + 50, box.y + box.height / 2);
    await expect(demand.getByRole('status')).toContainText('6 Mar, 00:00');
    await expect(demand.getByRole('status')).toContainText(`${number(summary.hours[0].consumption_kg_per_s, 2)} l/s`);

    // the arrow keys move on from there, hour by hour
    await chart.focus();
    await page.keyboard.press('ArrowRight');
    await expect(demand.getByRole('status')).toContainText('6 Mar, 01:00');
    await expect(demand.getByRole('status')).toContainText(`${number(summary.hours[1].consumption_kg_per_s, 2)} l/s`);
    await page.keyboard.press('ArrowRight');
    await expect(demand.getByRole('status')).toContainText('6 Mar, 02:00');
    await page.keyboard.press('ArrowLeft');
    await expect(demand.getByRole('status')).toContainText('6 Mar, 01:00');

    await demand.getByRole('button', { name: 'Table' }).click();
    await expect(demand.locator('tbody tr')).toHaveCount(48);
    await expect(demand.locator('tbody tr').last()).toContainText('7 Mar, 23:00');
    await expect(demand.locator('tbody tr').last()).toContainText(number(summary.hours[47].consumption_kg_per_s, 2));
  });

  test('condition and anomalies are listed component by component', async ({ page }) => {
    await signIn(page, owner);
    await page.goto('/');

    await page.getByRole('tab', { name: 'Condition' }).click();
    const pipes = summary.condition.pipes;
    await expect(page.getByText(`${number(pipes.total)} in total, mean wear ${number(pipes.mean_wear, 1)}%, highest ${number(pipes.max_wear, 1)}%`)).toBeVisible();
    const worst = summary.most_worn[0];
    const label = { junction: 'JUN', pipe: 'PIP', sink: 'SNK' }[worst.kind as 'junction' | 'pipe' | 'sink'];
    const worstRow = page.locator('tbody tr').first();
    await expect(worstRow).toContainText(`${label}-${String(worst.id).padStart(6, '0')}`);
    await expect(worstRow).toContainText(`${number(worst.wear, 1)}%`);

    await page.getByRole('tab', { name: /Anomalies/ }).click();
    await expect(page.getByRole('tab', { name: /Anomalies/ })).toContainText(number(summary.anomalies.total));
    const rows = page.locator('div.rounded-xl', { has: page.getByText('When each anomaly appeared') }).locator('tbody tr');
    await expect(rows).toHaveCount(summary.anomalies.total);
  });

  test('an earlier simulation can be picked', async ({ page }) => {
    await signIn(page, owner);
    await page.goto('/');
    await page.getByRole('combobox', { name: 'Simulation' }).click();
    await page.getByRole('option', { name: /^2 Mar 2026/ }).click();
    await expect(page.getByText('Over one day', { exact: false })).toBeVisible();
    await expect(page.getByText('2 Mar 2026', { exact: true })).toBeVisible();
  });
});
