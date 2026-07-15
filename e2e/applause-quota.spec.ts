import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { getApplausePeriodEndMs, getBeijingPeriods } from '@/modules/catalog/applause/domain';

type RegistryCharacter = {
  characterId: number;
  name: string;
  status: 'active' | 'retired';
};

const registry = JSON.parse(readFileSync(
  new URL('../data/catalog/applause/character-registry.json', import.meta.url),
  'utf8',
)) as { characters: RegistryCharacter[] };
const ACTIVE_APPLAUSE_CHARACTERS = registry.characters.filter(({ status }) => status === 'active');

function quotaHeaders(remaining: number): Record<string, string> {
  const date = new Date().toUTCString();
  const dateMs = Date.parse(date);
  const dayId = getBeijingPeriods(new Date(dateMs)).day;
  const resetAt = getApplausePeriodEndMs('day', dayId);
  if (resetAt === null) throw new Error('Expected a Beijing quota reset');
  return {
    date,
    ratelimit: `"applause-day";r=${remaining};t=${Math.ceil((resetAt - dateMs) / 1000)}`,
    'cache-control': 'private, no-store',
  };
}

test('daily quota ring follows first-press GET, POST authority, and refresh persistence', async ({ page }) => {
  await page.addInitScript(() => {
    const guard = 'daoyuan:e2e:applause-quota-v2-initialized';
    if (window.sessionStorage.getItem(guard)) return;
    window.sessionStorage.removeItem('daoyuan:applause-quota:v1');
    window.sessionStorage.removeItem('daoyuan:applause-quota:v2');
    window.sessionStorage.setItem(guard, '1');
  });
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));

  await page.route('**/api/auth/session', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'private, no-store' },
      body: JSON.stringify({
        authenticated: true,
        sessionKey: 'e2e-applause-session',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        profile: {
          username: 'applause-e2e',
          displayName: 'Applause E2E',
          avatarUrl: null,
        },
      }),
    });
  });

  const targetName = '林若悠';
  const target = ACTIVE_APPLAUSE_CHARACTERS.find((character) => character.name === targetName);
  if (!target) throw new Error(`Missing applause fixture: ${targetName}`);
  const weeklyCounts = new Map<number, number>([[target.characterId, 10]]);
  let quotaRequests = 0;
  let postRequests = 0;
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith('/quota')) quotaRequests += 1;
    if (url.pathname === '/api/v1/characters/applause' && request.method() === 'POST') {
      postRequests += 1;
    }
  });

  await page.route((url) => (
    url.pathname === '/api/v1/characters/applause'
    || url.pathname.startsWith('/api/v1/characters/applause/')
  ), async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/rankings/weekly')) {
      const asOf = new Date().toISOString();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'cache-control': 'public, max-age=0, must-revalidate' },
        body: JSON.stringify({
          schemaVersion: 1,
          asOf,
          timezone: 'Asia/Shanghai',
          periods: { week: getBeijingPeriods(new Date(asOf)).week },
          characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => ({
            characterId,
            week: weeklyCounts.get(characterId) ?? 0,
          })),
        }),
      });
      return;
    }
    if (url.pathname.endsWith('/quota')) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      await route.fulfill({ status: 204, headers: quotaHeaders(173), body: '' });
      return;
    }
    if (url.pathname === '/api/v1/characters/applause' && request.method() === 'POST') {
      const body = request.postDataJSON() as {
        increments: Array<{ characterId: number; delta: number }>;
      };
      const appliedAt = new Date().toISOString();
      const periods = getBeijingPeriods(new Date(appliedAt));
      const totalDelta = body.increments.reduce((sum, increment) => sum + increment.delta, 0);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: quotaHeaders(Math.max(0, 173 - totalDelta)),
        body: JSON.stringify({
          schemaVersion: 1,
          appliedAt,
          timezone: 'Asia/Shanghai',
          periods,
          applied: body.increments.map((increment) => {
            const week = (weeklyCounts.get(increment.characterId) ?? 0) + increment.delta;
            weeklyCounts.set(increment.characterId, week);
            return {
              ...increment,
              counts: { day: week, week, month: week, year: week, total: week },
            };
          }),
        }),
      });
      return;
    }
    await route.fulfill({ status: 404, body: '' });
  });

  await page.goto('/v52');
  await expect(page.getByRole('heading', { name: '《道渊》人物小全' })).toBeVisible();
  await page.getByRole('searchbox', { name: '搜索人物' }).fill(targetName);
  const card = page.getByTestId(`character-card-${targetName}`);
  await expect(card).toBeVisible();
  const applause = card.getByRole('button', { name: `为 ${targetName} 点赞` });

  await applause.click();
  const popover = page.locator('[data-applause-count-popover-open="true"]');
  const ring = popover.locator('.c-applause-quota-ring');
  await expect(popover).toBeVisible();
  await expect(ring).toHaveAttribute('data-state', 'unknown');
  await expect(ring).toHaveAttribute('data-remaining', '200');
  await applause.click();
  await applause.click();
  await expect.poll(() => quotaRequests).toBe(1);
  await expect(popover).toHaveAttribute('data-current-value', '13');
  await expect(ring).toHaveAttribute('data-state', 'authoritative');
  await expect(ring).toHaveAttribute('data-remaining', '170');
  const geometry = await popover.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      flexLayout: getComputedStyle(element).display.includes('flex'),
      left: rect.left,
      right: rect.right,
      viewportWidth: window.innerWidth,
    };
  });
  expect(geometry.flexLayout).toBe(true);
  expect(geometry.left).toBeGreaterThanOrEqual(0);
  expect(geometry.right).toBeLessThanOrEqual(geometry.viewportWidth);
  await page.screenshot({ path: '/tmp/daoyuan-applause-quota-popover.png' });
  await expect.poll(() => postRequests).toBe(1);
  await expect.poll(() => page.evaluate(() => {
    const raw = window.sessionStorage.getItem('daoyuan:applause-quota:v2');
    if (!raw) return null;
    return (JSON.parse(raw) as { localSnapshot?: { remaining?: number } })
      .localSnapshot?.remaining ?? null;
  })).toBe(170);

  await page.reload();
  await page.getByRole('searchbox', { name: '搜索人物' }).fill(targetName);
  const refreshedButton = page
    .getByTestId(`character-card-${targetName}`)
    .getByRole('button', { name: `为 ${targetName} 点赞` });
  await refreshedButton.click();
  await expect.poll(() => quotaRequests).toBe(1);
  await expect(page.locator('.c-applause-quota-ring')).toHaveAttribute('data-state', 'authoritative');
  expect(consoleErrors).toEqual([]);
  expect(await page.locator('[data-nextjs-dialog]').count()).toBe(0);
});
