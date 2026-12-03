import { expect, test, type Page } from '@playwright/test';
import type { DaoyuanWorkshopPublicApi } from '@daoyuan/tavern-runtime/runtime';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import {
  installWorkshopBootstrap as installTavernBootstrap,
  type TavernFixture,
} from '../fixtures/workshop-tavern';
import {
  historicalWorkshopRevisions,
  installHistoricalWorkshopRuntime,
  readHistoricalWorkshopState,
} from '../fixtures/workshop-historical-runtime';
import { skipUnavailableCloudWebkit } from '../fixtures/cloud-browser-coverage';

skipUnavailableCloudWebkit('Workshop runtime');

let origin: string;
let server: ReturnType<typeof createServer>;
const bundles = new Map<string, string>();
const controllerRequests: string[] = [];
let releaseDelayedController: (() => void) | undefined;

const currentRelease = 'browser-current-release';
const recoveryFragment = 'Workshop';
type BrowserRuntime = Readonly<{
  lifecycle: Readonly<{ registration: Readonly<{ releaseId: string }> }>;
}>;
const hostHtml = `<!doctype html><html lang="en"><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Workshop runtime upgrade Tavern fixture</title></head><body>
  <main id="chat">Tavern fixture chat</main>
  <textarea id="character_json_data" hidden></textarea>
  <button type="button" id="workshop-button">道渊工坊</button>
  <button type="button" id="slash-command">Run /dymod</button>
</body></html>`;

test.beforeAll(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://fixture.invalid');
    const send = (body: string, contentType: string) => {
      response.writeHead(200, {
        'Cache-Control': 'no-store',
        'Content-Type': contentType,
      });
      response.end(body);
    };
    if (url.pathname === '/host') {
      send(hostHtml, 'text/html; charset=utf-8');
      return;
    }
    if (url.pathname === '/workshop/configurations') {
      // Only the remote page boundary is a fixture; the enclosing controller,
      // session URL, modal, public API and bootstrap are actual built source.
      send('<!doctype html><title>Workshop page boundary</title><h1>Workshop page boundary</h1>',
        'text/html; charset=utf-8');
      return;
    }
    const body = bundles.get(url.pathname);
    if (body !== undefined) {
      if (url.pathname.endsWith('daoyuan-workshop-controller.js')) {
        controllerRequests.push(request.url ?? '');
        if (url.searchParams.has('delayed')) {
          releaseDelayedController = () => {
            releaseDelayedController = undefined;
            send(body, 'text/javascript');
          };
          return;
        }
      }
      send(body, 'text/javascript');
      return;
    }
    response.writeHead(404);
    response.end('not found');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const scriptsRoot = fileURLToPath(new URL('../../apps/scripts', import.meta.url));
  const variants = [
    { name: 'current', releaseId: currentRelease, channel: 'prod', workshopOrigin: origin },
    { name: 'other-release', releaseId: 'browser-other-release', channel: 'prod', workshopOrigin: origin },
    { name: 'other-channel', releaseId: currentRelease, channel: 'preview', workshopOrigin: origin },
    { name: 'other-origin', releaseId: currentRelease, channel: 'prod', workshopOrigin: 'https://other.example' },
  ];
  await Promise.all(variants.map(async (variant) => {
    for (const entry of ['bootstrap', 'controller']) {
      if (
        entry === 'controller'
        && variant.name !== 'current'
        && variant.name !== 'other-release'
      ) continue;
      const result = await build({
        absWorkingDir: scriptsRoot,
        entryPoints: [`src/entrypoints/workshop-${entry}.ts`],
        bundle: true,
        format: 'esm',
        target: 'es2022',
        minify: true,
        write: false,
        define: {
          __DAOYUAN_WORKSHOP_APP_ORIGIN__: JSON.stringify(variant.workshopOrigin),
          __DAOYUAN_WORKSHOP_CHANNEL__: JSON.stringify(variant.channel),
          __DAOYUAN_WORKSHOP_RELEASE_ID__: JSON.stringify(variant.releaseId),
          __DAOYUAN_WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY__: 'null',
          __DAOYUAN_WORKSHOP_SENTRY_DSN__: 'null',
        },
      });
      const body = result.outputFiles[0]?.text;
      if (!body) throw new Error(`Missing ${entry} bundle`);
      const filename = entry === 'bootstrap'
        ? 'daoyuan-workshop.js'
        : 'daoyuan-workshop-controller.js';
      bundles.set(`/${variant.name}/${filename}`, body);
    }
  }));
  bundles.set('/skew/daoyuan-workshop.js',
    bundles.get('/current/daoyuan-workshop.js')!);
  bundles.set('/skew/daoyuan-workshop-controller.js',
    bundles.get('/other-release/daoyuan-workshop-controller.js')!);
  const refreshModule = await build({
    absWorkingDir: scriptsRoot,
    entryPoints: [fileURLToPath(import.meta.resolve('@daoyuan/tavern-runtime/entrypoint/character-refresh'))],
    bundle: true, format: 'esm', target: 'es2022', write: false,
  });
  bundles.set('/character-refresh.js', refreshModule.outputFiles[0]!.text);
});

test.afterAll(async () => {
  if (!server) return;
  releaseDelayedController?.();
  server?.closeAllConnections();
  await new Promise<void>((resolve, reject) => {
    server?.close((error) => error ? reject(error) : resolve());
  });
});

test.beforeEach(() => {
  controllerRequests.length = 0;
  releaseDelayedController = undefined;
});

async function openTavern(page: Page): Promise<void> {
  await page.goto(`${origin}/host`);
  await expect(page).toHaveTitle('Workshop runtime upgrade Tavern fixture');
  await expect(page.locator('#chat')).toHaveText('Tavern fixture chat');
  await page.evaluate(() => {
    const target = window as typeof window & Record<string, unknown>;
    // DOM adapter only for Tavern's host-provided Toastr API. It implements
    // timeout, escaping and close behavior, so assertions observe rendered UI.
    const notices = new Map<string, HTMLElement>();
    target.toastr = {
      error(message: string, title: string, options: {
        timeOut?: number; extendedTimeOut?: number; closeButton?: boolean;
        escapeHtml?: boolean; preventDuplicates?: boolean; onHidden?: () => void;
      } = {}) {
        if (options.preventDuplicates && notices.get(message)?.isConnected) {
          return undefined;
        }
        const notice = document.createElement('section');
        notice.setAttribute('role', 'alert');
        const heading = document.createElement('strong');
        heading.textContent = title;
        const content = document.createElement('p');
        if (options.escapeHtml) content.textContent = message;
        else content.innerHTML = message;
        notice.append(heading, content);
        const remove = () => { notice.remove(); options.onHidden?.(); };
        if (options.closeButton) {
          const close = document.createElement('button');
          close.textContent = 'Dismiss notice';
          close.addEventListener('click', remove);
          notice.append(close);
        }
        document.body.append(notice);
        notices.set(message, notice);
        const timeout = options.timeOut ?? 5000;
        if (timeout > 0) setTimeout(remove, timeout);
      },
    };
    document.querySelector('#workshop-button')?.addEventListener('click', () => {
      (target.__workshopTavernFixture as TavernFixture)
        .emitButtonClicked('道渊工坊');
    });
    document.querySelector('#slash-command')?.addEventListener('click', () => {
      (target.__workshopTavernFixture as TavernFixture)
        .slashCommands.dymod?.callback();
    });
  });
}

function bootstrapUrl(variant = 'current', query = ''): string {
  return `${origin}/${variant}/daoyuan-workshop.js${query}`;
}

async function installWorkshopBootstrap(
  page: Page,
  url: string,
  options: Parameters<typeof installTavernBootstrap>[2] = {},
): Promise<void> {
  await installTavernBootstrap(page, url, {
    ...options,
    jsSlashRunnerCleanup: true,
  });
}

async function destroyScriptRunners(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.querySelectorAll('iframe[data-js-slash-runner]')
      .forEach((runner) => runner.remove());
  });
  await expect(page.locator('iframe[data-js-slash-runner]')).toHaveCount(0);
}

async function expectRecoveryFromScriptButton(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: '道渊工坊', exact: true });
  const notice = page.getByRole('alert').filter({ hasText: recoveryFragment });
  await expect(notice).toBeVisible();
  await button.click();
  await expect(notice).toHaveCount(1);
  await expect(notice).toContainText(/refresh|check/iu);
  await notice.getByRole('button', { name: 'Dismiss notice' }).click();
  await expect(notice).toHaveCount(0);
  await button.click();
  await expect(notice).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('#chat')).toHaveText('Tavern fixture chat');
}

async function expectNoSlashCommand(page: Page): Promise<void> {
  expect(await page.evaluate(() => {
    const fixture = Reflect.get(window, '__workshopTavernFixture') as TavernFixture;
    return {
      absent: fixture.slashCommands.dymod === undefined,
      registrations: fixture.slashCommandRegistrations.length,
    };
  })).toEqual({ absent: true, registrations: 0 });
}

async function expectRecoveryWithoutController(page: Page): Promise<void> {
  await expectRecoveryFromScriptButton(page);
  await expectNoSlashCommand(page);
}

async function expectCurrentOpen(page: Page, actions = ['道渊工坊', 'Run /dymod']): Promise<void> {
  await expect.poll(() => page.evaluate(() => {
    const runtime = Reflect.get(window, '__DaoyuanWorkshopRuntime__') as
      | BrowserRuntime | undefined;
    return runtime?.lifecycle?.registration?.releaseId;
  })).toBe(currentRelease);
  for (const name of actions) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const frame = page.getByTitle('DaoYuan Workshop', { exact: true });
    await expect(frame).toHaveCount(1);
    const url = new URL(await frame.getAttribute('src') ?? 'about:blank');
    expect(`${url.origin}${url.pathname}`).toBe(`${origin}/workshop/configurations`);
    expect(url.searchParams.get('tavernSurface')).toBe('1');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
  }
  await expect(page.getByRole('alert')).toHaveCount(0);
}

test('the JS-Slash-Runner parent proxy opens the current controller', async ({ page }) => {
  await openTavern(page);
  await installWorkshopBootstrap(page, bootstrapUrl());
  expect(await page.evaluate(() => {
    const runner = document.querySelector<HTMLIFrameElement>('iframe[data-js-slash-runner]');
    const parent = runner?.contentWindow?.parent;
    if (!parent) throw new Error('Missing runner parent');
    const boundPromise = Reflect.get(parent, 'Promise') as PromiseConstructor;
    const descriptorPromise = Object.getOwnPropertyDescriptor(parent, 'Promise')
      ?.value as PromiseConstructor | undefined;
    return {
      wrappedParent: parent !== window,
      boundResolve: typeof boundPromise.resolve,
      descriptorResolve: typeof descriptorPromise?.resolve,
    };
  })).toEqual({
    wrappedParent: true,
    boundResolve: 'undefined',
    descriptorResolve: 'function',
  });
  await expectCurrentOpen(page);
  expect(controllerRequests).toHaveLength(1);
});

test('1.13 resolves refresh in the host module realm and opens Workshop', async ({ page }) => {
  // LAN HTTP Tavern pages can expose getRandomValues without randomUUID.
  await page.addInitScript(() => {
    Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined, configurable: true });
  });
  await openTavern(page);
  await page.route('**/script.js?native=1.13', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `let refreshes = 0;
      export function getOneCharacter(avatar) {
        document.querySelector('#chat').textContent = avatar + ':' + (++refreshes);
      }
      getOneCharacter('host');`,
  }));
  await page.addScriptTag({ type: 'module', url: `${origin}/script.js?native=1.13` });
  await expect(page.locator('#chat')).toHaveText('host:1');
  await installWorkshopBootstrap(page, bootstrapUrl(), { nativeCharacterRefresh: true });
  await expectCurrentOpen(page);
  const runner = page.frames().find((frame) => frame !== page.mainFrame());
  if (!runner) throw new Error('Missing runner');
  await runner.evaluate(async (moduleUrl) => {
    const { resolveWorkshopTavernCharacterRefresh } = await import(moduleUrl) as {
      resolveWorkshopTavernCharacterRefresh(source: Window, target: Window):
        Promise<(avatar: string) => unknown>;
    };
    const host = window.parent.document.defaultView;
    if (!host) throw new Error('Missing host window');
    const refresh = await resolveWorkshopTavernCharacterRefresh(window, host);
    await refresh('captured.png');
  }, `${origin}/character-refresh.js`);
  // A second script.js instance in the runner would update its own document
  // or restart the module-local counter instead of updating the host's state.
  await expect(page.locator('#chat')).toHaveText('captured.png:2');
  expect(controllerRequests).toHaveLength(1);
});

test('1.13 rejects a native module without refresh before installing a controller', async ({ page }) => {
  await openTavern(page);
  await page.route('**/script.js', (route) => route.fulfill({
    contentType: 'text/javascript', body: 'export const getOneCharacter = null;',
  }));
  await page.addScriptTag({ type: 'module', url: `${origin}/script.js` });
  await installWorkshopBootstrap(page, bootstrapUrl(), { nativeCharacterRefresh: true });
  await expectRecoveryWithoutController(page);
  expect(controllerRequests).toHaveLength(0);
});

for (const revision of historicalWorkshopRevisions) {
  test(`historical ${revision} stays intact until whole-parent reload`, async ({ page }, testInfo) => {
    await openTavern(page);
    await installHistoricalWorkshopRuntime(page, revision);
    await page.clock.install();
    await installWorkshopBootstrap(page, bootstrapUrl());
    await expectRecoveryWithoutController(page);
    await expect(page.getByRole('alert')).toContainText(/refresh.*Tavern/iu);
    await page.clock.fastForward(6_000);
    await expect(page.getByRole('alert')).toContainText(recoveryFragment);
    await page.clock.resume();
    expect(await readHistoricalWorkshopState(page)).toEqual({
      runtimePreserved: true, apiPreserved: true, bridgePreserved: true, calls: [],
    });
    expect(controllerRequests).toHaveLength(0);
    await page.screenshot({ path: testInfo.outputPath(`historical-${revision}-recovery.png`) });
    // Reload without reinstalling the disabled historical script. A script
    // iframe restart alone would preserve the globals tested above.
    await openTavern(page);
    await installWorkshopBootstrap(page, bootstrapUrl());
    await expectCurrentOpen(page);
    expect(controllerRequests).toHaveLength(1);
  });
}

for (const variant of ['other-release', 'other-channel', 'other-origin']) {
  test(`current parent refuses ${variant} bootstrap without changing loaded identity`, async ({ page }) => {
    await openTavern(page);
    await installWorkshopBootstrap(page, bootstrapUrl());
    await expectCurrentOpen(page);
    await page.evaluate(() => {
      Reflect.set(window, '__initialRuntime', Reflect.get(window, '__DaoyuanWorkshopRuntime__'));
      Reflect.set(window, '__initialBridge', Reflect.get(window, '__DaoYuanWorkshopTavernBridge__'));
    });
    await installWorkshopBootstrap(page, bootstrapUrl(variant), { newRunner: true });
    await expectRecoveryFromScriptButton(page);
    expect(await page.evaluate(() => ({
      sameRuntime: Reflect.get(window, '__initialRuntime') === Reflect.get(window, '__DaoyuanWorkshopRuntime__'),
      sameBridge: Reflect.get(window, '__initialBridge') === Reflect.get(window, '__DaoYuanWorkshopTavernBridge__'),
      registrations: (Reflect.get(window, '__workshopTavernFixture') as TavernFixture).slashCommandRegistrations.length,
    }))).toEqual({ sameRuntime: true, sameBridge: true, registrations: 1 });
    await page.getByRole('alert').getByRole('button', { name: 'Dismiss notice' }).click();
    await expectCurrentOpen(page, ['Run /dymod']);
    expect(controllerRequests).toHaveLength(1);
  });
}

test('same-release inflight and repeated bootstraps share one real controller load', async ({ page }) => {
  await openTavern(page);
  await installWorkshopBootstrap(page, bootstrapUrl('current', '?delayed=1'));
  await expect.poll(() => controllerRequests.length).toBe(1);
  await installWorkshopBootstrap(page, bootstrapUrl('current', '?rerun=2'), {
    newRunner: true,
  });
  expect(controllerRequests).toHaveLength(1);
  await expectNoSlashCommand(page);
  releaseDelayedController?.();
  await expectCurrentOpen(page);
  await installWorkshopBootstrap(page, bootstrapUrl('current', '?rerun=3'));
  await expectCurrentOpen(page);
  expect(controllerRequests).toHaveLength(1);
});

test('restarting a protected script preserves the ready parent controller and public API', async ({ page }) => {
  await openTavern(page);
  await installWorkshopBootstrap(page, bootstrapUrl());
  await expectCurrentOpen(page);
  const initial = await page.evaluateHandle(() => {
    const runner = document.querySelector<HTMLIFrameElement>('iframe[data-js-slash-runner]');
    const parent = runner?.contentWindow?.parent;
    if (!parent) throw new Error('Missing runner parent');
    Reflect.set(parent, '__runnerOwnedTemporaryValue', true);
    const temporary = parent.document.createElement('aside');
    temporary.textContent = 'Runner-owned temporary content';
    parent.document.body.append(temporary);
    return {
      runtime: Reflect.get(window, '__DaoyuanWorkshopRuntime__') as BrowserRuntime,
      api: Reflect.get(window, 'DaoyuanWorkshopAPI') as DaoyuanWorkshopPublicApi,
    };
  });
  expect(await initial.evaluate(({ runtime, api }) => ({
    runtime: Object.keys(runtime),
    api: Object.keys(api),
  }))).toEqual({
    runtime: ['registerBridge', 'open', 'close', 'uninstall', 'api', 'lifecycle', 'characters'],
    api: ['open', 'getEntry', 'getImages'],
  });
  await expect(page.getByText('Runner-owned temporary content', { exact: true }))
    .toBeVisible();
  await destroyScriptRunners(page);
  await expect(page.getByText('Runner-owned temporary content', { exact: true }))
    .toHaveCount(0);
  expect(await page.evaluate(() => Object.hasOwn(window, '__runnerOwnedTemporaryValue')))
    .toBe(false);
  expect(await initial.evaluate(async ({ runtime, api }) => ({
    sameRuntime: runtime === Reflect.get(window, '__DaoyuanWorkshopRuntime__'),
    sameApi: api === Reflect.get(window, 'DaoyuanWorkshopAPI'),
    bridgeRetired: Reflect.get(window, '__DaoYuanWorkshopTavernBridge__') === undefined,
    entryError: await api.getEntry().then(() => undefined, (error: { code: string }) => error.code),
  }))).toEqual({ sameRuntime: true, sameApi: true, bridgeRetired: true, entryError: 'WORKSHOP_API_STALE' });
  await installWorkshopBootstrap(page, bootstrapUrl('current', '?restarted=1'), {
    newRunner: true,
  });
  await expectCurrentOpen(page);
  expect(await initial.evaluate(async ({ runtime, api }) => ({
    sameRuntime: runtime === Reflect.get(window, '__DaoyuanWorkshopRuntime__'),
    sameApi: api === Reflect.get(window, 'DaoyuanWorkshopAPI'),
    entries: (await api.getEntry()).data.entries,
    registrations: (Reflect.get(window, '__workshopTavernFixture') as TavernFixture).slashCommandRegistrations.length,
  }))).toEqual({ sameRuntime: true, sameApi: true, entries: [], registrations: 1 });
  expect(controllerRequests).toHaveLength(1);
});

test('conflicting inflight bootstrap cannot replace the first bridge or load a controller', async ({ page }) => {
  await openTavern(page);
  await installWorkshopBootstrap(page, bootstrapUrl('current', '?delayed=1'));
  await expect.poll(() => controllerRequests.length).toBe(1);
  await page.evaluate(() => Reflect.set(window, '__initialBridge', Reflect.get(window, '__DaoYuanWorkshopTavernBridge__')));
  await installWorkshopBootstrap(page, bootstrapUrl('other-release'), { newRunner: true });
  await expectRecoveryWithoutController(page);
  expect(await page.evaluate(() => Reflect.get(window, '__initialBridge') === Reflect.get(window, '__DaoYuanWorkshopTavernBridge__'))).toBe(true);
  expect(controllerRequests).toHaveLength(1);
  releaseDelayedController?.();
  await expect.poll(() => page.evaluate(() => {
    const runtime = Reflect.get(window, '__DaoyuanWorkshopRuntime__') as
      | BrowserRuntime | undefined;
    return runtime?.lifecycle.registration.releaseId;
  })).toBe(currentRelease);
});

test('destroying the initiating iframe during load gives the next runner bounded recovery', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await openTavern(page);
  await installWorkshopBootstrap(page, bootstrapUrl('current', '?delayed=destroyed-runner'));
  await expect.poll(() => controllerRequests.length).toBe(1);
  await page.evaluate(() => {
    Reflect.set(window, '__initialBridge', Reflect.get(window, '__DaoYuanWorkshopTavernBridge__'));
  });
  await destroyScriptRunners(page);
  await installWorkshopBootstrap(page, bootstrapUrl('current', '?replacement-runner=1'), {
    newRunner: true,
  });
  await page.getByRole('button', { name: '道渊工坊', exact: true }).click();

  // Use native browser time: installing a virtual clock before destroying the
  // first realm could keep its cancelled timers alive and conceal this defect.
  await expect(page.getByRole('alert').filter({ hasText: recoveryFragment }))
    .toBeVisible({ timeout: 22_000 });
  await expectRecoveryWithoutController(page);
  expect(controllerRequests).toHaveLength(1);
  expect(await page.evaluate(() => Reflect.get(window, '__initialBridge')
    === Reflect.get(window, '__DaoYuanWorkshopTavernBridge__'))).toBe(true);
  expect(await page.evaluate(() => Object.hasOwn(window, 'DaoyuanWorkshopAPI')))
    .toBe(false);
  await page.screenshot({ path: testInfo.outputPath('destroyed-runner-recovery.png') });

  // The timed-out HTTP import is not cancelled. Even after its late response,
  // another runner must retain the uncertain owner and refuse a second load.
  const lateResponse = page.waitForResponse((response) => (
    response.url().includes('daoyuan-workshop-controller.js?delayed=destroyed-runner')
  ));
  releaseDelayedController?.();
  await (await lateResponse).finished();
  await page.getByRole('alert').getByRole('button', { name: 'Dismiss notice' }).click();
  await destroyScriptRunners(page);
  await installWorkshopBootstrap(page, bootstrapUrl('current', '?replacement-runner=2'), {
    newRunner: true,
  });
  await page.getByRole('button', { name: '道渊工坊', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: recoveryFragment }))
    .toBeVisible({ timeout: 22_000 });
  await expectRecoveryWithoutController(page);
  expect(controllerRequests).toHaveLength(1);
  expect(await page.evaluate(() => Reflect.get(window, '__initialBridge')
    === Reflect.get(window, '__DaoYuanWorkshopTavernBridge__'))).toBe(true);
  expect(await page.evaluate(() => Object.hasOwn(window, 'DaoyuanWorkshopAPI')))
    .toBe(false);
});

test('a controller bundle with a different release is never published as current', async ({ page }) => {
  await openTavern(page);
  await installWorkshopBootstrap(page, bootstrapUrl('skew'));
  await expectRecoveryWithoutController(page);
  await expect(page.getByRole('alert')).toContainText(/refresh.*Tavern/iu);
  expect(await page.evaluate(() => Object.hasOwn(window, 'DaoyuanWorkshopAPI')))
    .toBe(false);
  expect(controllerRequests).toHaveLength(1);
});
