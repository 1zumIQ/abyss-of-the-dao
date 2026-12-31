import { expect, test } from '@playwright/test';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import {
  applausePostRequestCodec,
  applausePostResponseCodec,
  applauseWeeklyResponseCodec,
} from '@daoyuan/applause/protocol';
import {
  getApplausePeriodEndMs,
  getBeijingPeriods,
} from '@daoyuan/applause/domain';
import { wikiGallery as gallery } from './fixtures/app-copy';

function quotaHeaders(remaining: number, characterRemaining: number, characterId: number): Record<string, string> {
  const date = new Date().toUTCString();
  const dateMs = Date.parse(date);
  const dayId = getBeijingPeriods(new Date(dateMs)).day;
  const resetAt = getApplausePeriodEndMs('day', dayId);
  if (resetAt === null) throw new Error('Expected a Beijing quota reset');
  return {
    date,
    ratelimit: `"applause-day";r=${remaining};t=${Math.ceil((resetAt - dateMs) / 1000)}, "applause-character-day";id=${characterId};r=${characterRemaining};t=${Math.ceil((resetAt - dateMs) / 1000)}`,
    'cache-control': 'private, no-store',
  };
}

test('daily quota ring follows first-press GET, POST authority, and refresh persistence', async ({ page }) => {
  await page.addInitScript(() => {
    const guard = 'daoyuan:e2e:applause-quota-v2-initialized';
    if (window.sessionStorage.getItem(guard)) return;
    window.sessionStorage.removeItem('daoyuan:applause-quota:v1');
    window.sessionStorage.removeItem('daoyuan:applause-quota:v2');
    window.sessionStorage.removeItem('daoyuan:applause-quota');
    window.sessionStorage.setItem(guard, '1');
  });
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    // The unavailable notification Worker below reports its refused requests.
    if (message.type() === 'error' && !message.location().url.includes('/api/notifications/')) {
      consoleErrors.push(message.text());
    }
  });
  // Third-party analytics is outside this test and rejects the 127.0.0.1 origin.
  await page.route('https://static.cloudflareinsights.com/**', (route) => route.fulfill({
    contentType: 'text/javascript', body: '',
  }));
  // Whether Workshop browsing is on is outside this test too; the endpoint says no with a 404.
  await page.route('**/api/v1/workshop-wiki/visibility', (route) => route.fulfill({ status: 204 }));
  page.on('pageerror', (error) => consoleErrors.push(error.message));

  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'image') return route.fallback();
    await route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="#444"/></svg>',
    });
  });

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

  // The signed-in shell also opens the notification Worker, which cannot verify
  // this routed session. Keep that service unavailable rather than letting its
  // 401 expire the session under test.
  await page.route('**/api/notifications/v1/ticket', (route) => route.fulfill({ status: 503, body: '' }));
  await page.routeWebSocket('**/api/notifications/v1/**', (socket) => socket.close({ code: 1011 }));

  const targetName = '林若悠';
  const target = ACTIVE_APPLAUSE_CHARACTERS.find((character) => character.name === targetName);
  if (!target) throw new Error(`Missing applause fixture: ${targetName}`);
  const weeklyCounts = new Map<number, number>([[target.characterId, 10]]);
  let quotaRequests = 0;
  let postedDelta = 0;
  let releaseQuota = () => {};
  const quotaResponse = new Promise<void>((resolve) => { releaseQuota = resolve; });
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith('/quota')) quotaRequests += 1;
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
        body: JSON.stringify(applauseWeeklyResponseCodec.encode({
          asOf,
          timezone: 'Asia/Shanghai',
          periods: { week: getBeijingPeriods(new Date(asOf)).week },
          characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => ({ characterId, week: weeklyCounts.get(characterId) ?? 0 })),
        })),
      });
      return;
    }
    if (url.pathname.endsWith('/quota')) {
      await quotaResponse;
      await route.fulfill({ status: 204, headers: quotaHeaders(173, 70, target.characterId), body: '' });
      return;
    }
    if (url.pathname === '/api/v1/characters/applause' && request.method() === 'POST') {
      const body = applausePostRequestCodec.decode(request.postDataJSON()).data;
      const appliedAt = new Date().toISOString();
      const periods = getBeijingPeriods(new Date(appliedAt));
      const totalDelta = body.increments.reduce((sum, increment) => sum + increment.delta, 0);
      postedDelta += totalDelta;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: quotaHeaders(173 - postedDelta, 70 - postedDelta, target.characterId),
        body: JSON.stringify(applausePostResponseCodec.encode({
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
        })),
      });
      return;
    }
    await route.fulfill({ status: 404, body: '' });
  });

  await page.goto('/v52');
  await expect(page.getByRole('heading', { level: 1, name: gallery('characterCatalog') })).toBeVisible();
  await page.getByRole('button', { name: gallery('searchCharacters') }).click();
  await page.getByRole('searchbox', { name: gallery('searchCharacters') }).fill(targetName);
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: targetName, exact: true }) });
  await expect(card).toBeVisible();
  const applause = card.getByRole('button', { name: `Applaud ${targetName}` });

  await applause.click();
  await expect(applause).toHaveAttribute('aria-expanded', 'true');
  const feedbackId = await applause.getAttribute('aria-controls');
  if (!feedbackId) throw new Error('Expanded applause button must identify its feedback');
  const popover = page.locator(`[id="${feedbackId}"]`);
  await expect(popover.getByText('80', { exact: true })).toBeVisible();
  releaseQuota();
  await applause.click();
  await applause.click();
  await expect.poll(() => quotaRequests).toBe(1);
  await expect(popover.getByText('67', { exact: true })).toBeVisible();
  const geometry = await popover.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      viewportWidth: window.innerWidth,
    };
  });
  expect(geometry.left).toBeGreaterThanOrEqual(0);
  expect(geometry.right).toBeLessThanOrEqual(geometry.viewportWidth);
  await expect.poll(() => postedDelta).toBe(3);

  await page.reload();
  await page.getByRole('button', { name: gallery('searchCharacters') }).click();
  await page.getByRole('searchbox', { name: gallery('searchCharacters') }).fill(targetName);
  const refreshedButton = page
    .getByRole('article').filter({ has: page.getByRole('heading', { name: targetName, exact: true }) })
    .getByRole('button', { name: `Applaud ${targetName}` });
  await refreshedButton.click();
  await expect.poll(() => quotaRequests).toBe(1);
  await expect(refreshedButton).toHaveAttribute('aria-expanded', 'true');
  const restoredFeedbackId = await refreshedButton.getAttribute('aria-controls');
  if (!restoredFeedbackId) throw new Error('Refreshed applause must identify its feedback');
  // The new press reserves one increment from the persisted remaining quota.
  await expect(page.locator(`[id="${restoredFeedbackId}"]`).getByText('66', { exact: true })).toBeVisible();
  expect(consoleErrors).toEqual([]);
});
