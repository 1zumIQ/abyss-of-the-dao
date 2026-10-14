import { expect, test, type Page } from '@playwright/test';

import {
  startStaticReactSpa,
  type StaticReactSpa,
} from './static-react-spa';

type RoutePath = '/a' | '/b' | '/c';

type NavigationEventRecord = Readonly<{
  canIntercept: boolean;
  cancelable: boolean;
  destinationIndex: number;
  destinationKey: string;
  hasInfo: boolean;
  sameDocument: boolean;
}>;

type NavigationInstrumentation = Window & Readonly<{
  __WORKSHOP_NAVIGATION_API__: boolean;
  __WORKSHOP_NAVIGATION_EVENTS__: readonly NavigationEventRecord[];
}>;

let spa: StaticReactSpa | undefined;

test.beforeAll(async () => {
  spa = await startStaticReactSpa();
});

test.afterAll(async () => {
  await spa?.close();
});

function origin(): string {
  if (!spa) throw new Error('Workshop navigation fixture is not running');
  return spa.origin;
}

async function openHarness(page: Page, navigationApi = true) {
  const response = await page.goto(`${origin()}/a`);
  expect(response?.headers()['x-robots-tag']).toBe('noindex, nofollow');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex,nofollow');
  await expect(page.getByTestId('route')).toHaveText('/a');
  expect(await page.evaluate(() => (
    window as unknown as NavigationInstrumentation
  ).__WORKSHOP_NAVIGATION_API__)).toBe(navigationApi);
}

async function navigationEventCount(page: Page): Promise<number> {
  return page.evaluate(() => (
    window as unknown as NavigationInstrumentation
  ).__WORKSHOP_NAVIGATION_EVENTS__.length);
}

async function navigationEventsSince(
  page: Page,
  start: number,
): Promise<readonly NavigationEventRecord[]> {
  return page.evaluate((offset) => (
    window as unknown as NavigationInstrumentation
  ).__WORKSHOP_NAVIGATION_EVENTS__.slice(offset), start);
}

async function assertNavigationApiReplay(page: Page, start: number) {
  await expect.poll(async () => {
    const events = await navigationEventsSince(page, start);
    const requested = events.find((event) => (
      event.cancelable
      && event.canIntercept
      && event.sameDocument
      && event.destinationKey.length > 0
      && !event.hasInfo
    ));
    return Boolean(requested && events.some((event) => (
      event.hasInfo
      && event.sameDocument
      && event.destinationIndex === requested.destinationIndex
      && event.destinationKey === requested.destinationKey
    )));
  }).toBe(true);
}

async function assertNextLikeHistoryState(
  page: Page,
  path: RoutePath,
  expectedPosition: number,
) {
  await expect.poll(() => page.evaluate(() => {
    const asRecord = (value: unknown): Record<string, unknown> | null => (
      value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null
    );
    const asUnknownArray = (value: unknown): readonly unknown[] | null => (
      Array.isArray(value) ? value as readonly unknown[] : null
    );
    const state: unknown = window.history.state;
    const record = asRecord(state);
    if (!record) return null;
    const tree = asUnknownArray(record.__PRIVATE_NEXTJS_INTERNALS_TREE);
    const marker = asRecord(record.__daoyuanWorkshopDraftHistory);
    if (!tree || !marker) return null;
    const parallelRoutes = asRecord(tree.at(1));
    const children = asUnknownArray(parallelRoutes?.children);
    return {
      harnessRoute: record.harnessRoute,
      isNextAppRouterEntry: record.__NA,
      markerPosition: marker.position,
      markerSessionIdType: typeof marker.sessionId,
      segment: children?.at(0) ?? null,
    };
  })).toEqual({
    harnessRoute: path,
    isNextAppRouterEntry: true,
    markerPosition: expectedPosition,
    markerSessionIdType: 'string',
    segment: path.slice(1),
  });
}

async function pushRoute(page: Page, id: 'a' | 'b' | 'c') {
  await page.getByTestId(`nav-${id}`).click();
  await expect(page.getByTestId('route')).toHaveText(`/${id}`);
}

test('Forward saves the dirty A draft and replays the exact B entry', async ({ page }) => {
  await openHarness(page);
  await pushRoute(page, 'b');
  await page.evaluate(() => window.history.back());
  await expect(page.getByTestId('route')).toHaveText('/a');

  await page.getByTestId('input').fill('local-a-forward');
  await expect(page.getByTestId('save-state')).toHaveText('dirty');
  const eventStart = await navigationEventCount(page);
  await page.evaluate(() => window.history.forward());

  await expect(page).toHaveURL(`${origin()}/b`);
  await expect(page.getByTestId('route')).toHaveText('/b');
  await expect(page.getByTestId('server-a')).toHaveText('local-a-forward');
  await expect(page.getByTestId('server-a-revision')).toHaveText('r2');
  await expect(page.getByTestId('input')).toHaveValue('server-b');
  await assertNextLikeHistoryState(page, '/b', 1);
  await assertNavigationApiReplay(page, eventStart);
});

test('history.go(-2) saves C and lands on the exact A entry', async ({ page }) => {
  await openHarness(page);
  await pushRoute(page, 'b');
  await pushRoute(page, 'c');
  await page.getByTestId('input').fill('local-c-jump');

  const eventStart = await navigationEventCount(page);
  await page.evaluate(() => window.history.go(-2));

  await expect(page).toHaveURL(`${origin()}/a`);
  await expect(page.getByTestId('route')).toHaveText('/a');
  await expect(page.getByTestId('server-c')).toHaveText('local-c-jump');
  await expect(page.getByTestId('input')).toHaveValue('server-a');
  await assertNextLikeHistoryState(page, '/a', 0);
  await assertNavigationApiReplay(page, eventStart);
});

test('a held save coalesces a double Back into the first exact destination', async ({ page }) => {
  await openHarness(page);
  await pushRoute(page, 'b');
  await pushRoute(page, 'c');
  await page.getByTestId('input').fill('local-c-held');
  await page.getByTestId('mode-hold').click();

  const eventStart = await navigationEventCount(page);
  await page.evaluate(() => window.history.back());
  await expect(page.getByTestId('pending-save-count')).toHaveText('1');
  await expect(page.getByTestId('save-state')).toHaveText('saving');
  await expect(page).toHaveURL(`${origin()}/c`);

  await page.evaluate(() => window.history.back());
  await expect.poll(async () => {
    const events = await navigationEventsSince(page, eventStart);
    return events.filter((event) => (
      event.cancelable
      && event.canIntercept
      && event.sameDocument
      && !event.hasInfo
    )).length;
  }).toBeGreaterThanOrEqual(2);
  await expect(page).toHaveURL(`${origin()}/c`);

  await page.getByTestId('release-save').click();
  await expect(page).toHaveURL(`${origin()}/b`);
  await expect(page.getByTestId('route')).toHaveText('/b');
  await expect(page.getByTestId('server-c')).toHaveText('local-c-held');
  await assertNextLikeHistoryState(page, '/b', 1);
  await assertNavigationApiReplay(page, eventStart);
});

test('a 409 conflict preserves local input, then cancel and reload are deterministic', async ({
  page,
}) => {
  await openHarness(page);
  await pushRoute(page, 'b');
  await page.getByTestId('input').fill('local-b-conflict');
  const conflictModeButton = page.getByTestId('mode-conflict');
  await conflictModeButton.click();
  await expect(conflictModeButton).toBeFocused();

  await page.evaluate(() => window.history.back());
  await expect(page.getByTestId('save-state')).toHaveText('conflict');
  await expect(page.getByTestId('save-message')).toContainText('The draft was updated on another page. Reload the latest version.');
  await expect(page.getByTestId('input')).toHaveValue('local-b-conflict');
  await expect(page.getByTestId('server-b')).toHaveText('external-b');
  await expect(page).toHaveURL(`${origin()}/b`);

  const conflictDialog = page.getByRole('dialog', { name: "Version conflict" });
  await page.evaluate(() => window.history.back());
  await expect(conflictDialog).toBeVisible();
  await expect(conflictDialog.getByText('discards unsaved changes.')).toBeVisible();
  await expect(conflictDialog.getByRole('button', { name: "Cancel" })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(conflictDialog).toBeHidden();
  await expect(conflictModeButton).toBeFocused();
  await expect(page).toHaveURL(`${origin()}/b`);
  await expect(page.getByTestId('input')).toHaveValue('local-b-conflict');

  await page.evaluate(() => window.history.back());
  await expect(conflictDialog).toBeVisible();
  await conflictDialog.getByRole('button', { name: "Reload" }).click();
  await expect(page).toHaveURL(`${origin()}/b`);
  await expect(page.getByTestId('route')).toHaveText('/b');
  await expect.poll(() => page.evaluate(() => (
    performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  )?.type)).toBe('reload');
  await expect(page.getByTestId('save-state')).toHaveText('clean');
  await expect(page.getByTestId('input')).toHaveValue('external-b');
  await expect(page.getByTestId('server-b')).toHaveText('external-b');
  await expect(page.getByTestId('server-b-revision')).toHaveText('r2');
  await expect(page.getByTestId('save-attempt-count')).toHaveText('1');
  await assertNextLikeHistoryState(page, '/b', 0);
});

test('the popstate fallback saves a dirty history.go(-2) traversal exactly', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'navigation', {
      configurable: true,
      value: undefined,
    });
  });
  await openHarness(page, false);
  await pushRoute(page, 'b');
  await pushRoute(page, 'c');
  await page.getByTestId('input').fill('local-c-fallback');

  await page.evaluate(() => window.history.go(-2));

  await expect(page).toHaveURL(`${origin()}/a`);
  await expect(page.getByTestId('route')).toHaveText('/a');
  await expect(page.getByTestId('server-c')).toHaveText('local-c-fallback');
  await expect(page.getByTestId('server-c-revision')).toHaveText('r2');
  await expect(page.getByTestId('input')).toHaveValue('server-a');
  await assertNextLikeHistoryState(page, '/a', 0);
});
