import { expect, test } from '@playwright/test';
import { build } from 'esbuild';
import path from 'node:path';

const BUNDLE_PATH = '/__e2e__/daoyuan-applause-external-auth.js';
const TERM_BUNDLE_PATH = '/__e2e__/daoyuan-term-external-auth.js';
const ATTEMPT_ID = 'a'.repeat(32);
const POLL_SECRET = 's'.repeat(43);

test('Tauri widgets open external Auth and resume their embed sessions', async ({ baseURL, page }) => {
  if (!baseURL) throw new Error('Expected a Playwright baseURL.');
  const appOrigin = new URL(baseURL).origin;
  const [applauseBundle, termBundle] = await Promise.all([
    buildWidgetBundle('applause-widget.ts'),
    buildWidgetBundle('term-widget-runtime.ts'),
  ]);
  let authenticated = false;

  await page.addInitScript(() => {
    Object.defineProperty(window, '__TAURITAVERN__', {
      configurable: true,
      value: { abiVersion: 1, invoke: { safeInvoke: () => undefined } },
    });
    const opened: Array<{ href: string; target: string | undefined; args: number }> = [];
    Object.defineProperty(window, '__externalAuthOpens', { configurable: true, value: opened });
    window.open = (...args) => {
      opened.push({ href: String(args[0]), target: args[1], args: args.length });
      return null;
    };
  });
  await page.route(`**${BUNDLE_PATH}`, async (route) => {
    await route.fulfill({ body: applauseBundle, contentType: 'text/javascript; charset=utf-8' });
  });
  await page.route(`**${TERM_BUNDLE_PATH}`, async (route) => {
    await route.fulfill({ body: termBundle, contentType: 'text/javascript; charset=utf-8' });
  });
  await page.route('**/api/auth/session', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(authenticated ? {
        authenticated: true,
        profile: { username: 'dao_user', displayName: '道友', avatarUrl: null },
        sessionKey: 'external_auth_e2e_session',
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000).toISOString(),
      } : { authenticated: false }),
    });
  });
  await page.route('**/api/auth/embed/external/attempt', async (route) => {
    const value: unknown = route.request().postDataJSON();
    const returnTo = typeof value === 'object'
      && value !== null
      && 'data' in value
      && typeof value.data === 'object'
      && value.data !== null
      && 'returnTo' in value.data
      && typeof value.data.returnTo === 'string'
      ? value.data.returnTo
      : '/invalid';
    const startUrl = new URL('/api/auth/discord/start', appOrigin);
    startUrl.searchParams.set('surface', 'embed');
    startUrl.searchParams.set('mode', 'external');
    startUrl.searchParams.set('returnTo', returnTo);
    startUrl.searchParams.set('attemptId', ATTEMPT_ID);
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        schemaVersion: 1,
        data: {
          attemptId: ATTEMPT_ID,
          pollSecret: POLL_SECRET,
          expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
          startUrl: startUrl.toString(),
        },
      }),
    });
  });
  await page.route('**/api/auth/embed/external/attempt/result', async (route) => {
    authenticated = true;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ schemaVersion: 1, data: { status: 'succeeded' } }),
    });
  });

  await page.goto('/v52');
  await page.setContent(`
    <!doctype html>
    <script
      type="module"
      src="${new URL(BUNDLE_PATH, appOrigin).href}"
      data-app-origin="${appOrigin}"
      data-daoyuan-applause
    ></script>
    <daoyuan-applause character-id="2">点赞</daoyuan-applause>
  `);

  const applause = page.locator('daoyuan-applause');
  await expect(applause).toHaveAttribute('data-state', 'ready');
  await applause.click();

  const authFrame = page.frameLocator('[data-daoyuan-applause-runtime] iframe');
  await expect(authFrame.getByRole('heading', { name: '登录后点赞' })).toBeVisible();
  await authFrame.getByRole('button', { name: /使用 Discord 登录/u }).click();

  await expect.poll(() => page.evaluate(() => (
    (window as Window & { __externalAuthOpens?: unknown[] }).__externalAuthOpens ?? []
  ))).toHaveLength(1);
  const [applauseOpen] = await readExternalAuthOpens(page);
  expect(applauseOpen).toBeDefined();
  const applauseStartUrl = new URL(applauseOpen!.href);
  expect(applauseStartUrl.origin).toBe(appOrigin);
  expect(applauseStartUrl.pathname).toBe('/api/auth/discord/start');
  expect(applauseStartUrl.searchParams.get('mode')).toBe('external');
  expect(applauseStartUrl.searchParams.get('surface')).toBe('embed');
  expect(applauseStartUrl.searchParams.get('returnTo'))
    .toMatch(/^\/embed\/applause#channel=[a-f0-9]{32}$/u);
  expect(applauseOpen).toMatchObject({ target: '_blank', args: 2 });
  expect(applauseOpen!.href).not.toContain(POLL_SECRET);
  await expect(authFrame.getByText(
    '已在系统浏览器打开 Discord。完成后返回 TauriTavern，本页面会自动继续。',
  )).toBeVisible();
  await expect(authFrame.getByRole('heading', { name: '登录后点赞' })).toBeHidden();

  authenticated = false;
  await page.goto('/v52');
  await page.setContent(`
    <!doctype html>
    <script
      type="module"
      src="${new URL(TERM_BUNDLE_PATH, appOrigin).href}"
    ></script>
  `);
  await page.waitForFunction(() => Boolean(customElements.get('dao-modal-frame')));
  await page.evaluate((src) => {
    const frame = document.createElement('dao-modal-frame') as HTMLElement & {
      loadTrusted(href: string): boolean;
    };
    document.body.append(frame);
    if (!frame.loadTrusted(src)) throw new Error('Term frame rejected trusted embed URL');
  }, `${appOrigin}/embed/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0`);

  const termFrameHost = page.locator('dao-modal-frame');
  await expect(termFrameHost).toHaveAttribute('data-frame-ready', 'true');
  const termFrame = page.frameLocator('dao-modal-frame iframe');
  await termFrame.getByRole('button', { name: '为 林若悠 点赞' }).click();
  await expect(termFrame.getByRole('heading', { name: '登录后点赞' })).toBeVisible();
  await termFrame.getByRole('button', { name: /使用 Discord 登录/u }).click();

  await expect.poll(() => page.evaluate(() => (
    (window as Window & { __externalAuthOpens?: unknown[] }).__externalAuthOpens ?? []
  ))).toHaveLength(1);
  const [termOpen] = await readExternalAuthOpens(page);
  expect(termOpen).toBeDefined();
  const termStartUrl = new URL(termOpen!.href);
  expect(termStartUrl.origin).toBe(appOrigin);
  expect(termStartUrl.pathname).toBe('/api/auth/discord/start');
  expect(termStartUrl.searchParams.get('mode')).toBe('external');
  expect(termStartUrl.searchParams.get('surface')).toBe('embed');
  expect(termStartUrl.searchParams.get('returnTo'))
    .toBe('/embed/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  expect(termOpen).toMatchObject({ target: '_blank', args: 2 });
  await expect(termFrame.getByRole('heading', { name: '登录后点赞' })).toBeHidden();
});

async function buildWidgetBundle(entryPoint: string): Promise<string> {
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: [path.join(process.cwd(), 'apps/scripts/src/entrypoints', entryPoint)],
    format: 'esm',
    minify: false,
    sourcemap: false,
    target: 'es2022',
    write: false,
  });
  const output = result.outputFiles?.[0];
  if (!output) throw new Error(`Failed to build the ${entryPoint} browser fixture.`);
  return output.text;
}

async function readExternalAuthOpens(page: import('@playwright/test').Page) {
  return page.evaluate(() => (
    (window as Window & {
      __externalAuthOpens?: Array<{ href: string; target: string; args: number }>;
    }).__externalAuthOpens ?? []
  ));
}
