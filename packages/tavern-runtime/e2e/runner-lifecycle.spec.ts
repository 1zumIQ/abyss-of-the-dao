import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, test, type Page, type Route } from '@playwright/test';
import { tavernText } from '../src/messages';
import type { DaoyuanWorkshopPublicApi } from '../src/runtime/contracts';

type HostPage = Window & {
  fixture: ReturnType<typeof setupHost>;
  DaoyuanWorkshopAPI: DaoyuanWorkshopPublicApi;
  __DaoYuanWorkshopTavernBridge__: {
    applyWorldbookWrites: {
      createOrReplaceWorldbook(name: string, entries: readonly unknown[], options: { render: 'debounced' }, expected: string): Promise<unknown>;
    };
  };
};

declare const window: HostPage;

// The runner and controller below are separate ESM bundles executing in their actual realms.
let bootstrap: string;
let controller: string;
let incompatible: string;
test.beforeAll(async () => {
  const bundle = async (entry: string, release = 'release-a') => (await build({
    entryPoints: [fileURLToPath(new URL(entry, import.meta.url))],
    bundle: true, write: false, platform: 'browser', format: 'esm', target: 'es2022',
    loader: { '.css': 'empty' },
    define: {
      'process.env.NODE_ENV': '"production"',
      __DAOYUAN_WORKSHOP_APP_ORIGIN__: '"https://workshop.test"',
      __DAOYUAN_WORKSHOP_CHANNEL__: '"preview"',
      __DAOYUAN_WORKSHOP_RELEASE_ID__: JSON.stringify(release),
      __DAOYUAN_WORKSHOP_BUILD_ID__: 'undefined',
      __DAOYUAN_WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY__: 'null',
      __DAOYUAN_WORKSHOP_SENTRY_DSN__: 'null',
    },
  })).outputFiles[0]!.text;
  [bootstrap, controller, incompatible] = await Promise.all([
    bundle('../../../apps/scripts/src/entrypoints/workshop-bootstrap.ts'),
    bundle('../../../apps/scripts/src/entrypoints/workshop-controller.ts'),
    bundle('../../../apps/scripts/src/entrypoints/workshop-bootstrap.ts', 'release-b'),
  ]);
});

function setupHost() {
  const state = { primary: 'Book A' as string | null, publications: 0, registrations: 0, errors: [] as string[], warnings: [] as string[] };
  type Command = { name: string; callback(): string };
  const commands: Record<string, Command> = {};
  type Listener = (...args: unknown[]) => void;
  const listeners = new Map<string, Set<Listener>>();
  const events = {
    on(event: string, listener: Listener) {
      const set = listeners.get(event) ?? new Set<Listener>();
      listeners.set(event, set.add(listener));
    },
    removeListener(event: string, listener: Listener) { listeners.get(event)?.delete(listener); },
    emit(event: string, ...args: unknown[]) { for (const listener of listeners.get(event) ?? []) listener(...args); },
  };
  const context = {
    characterId: 0, characters: [{ avatar: 'card.png', name: 'Card', data: { extensions: {} } }],
    getRequestHeaders: () => ({}), getOneCharacter() {}, loadWorldInfo() {}, reloadCurrentChat() {}, selectCharacterById() {},
    saveSettingsDebounced() {}, extensionPrompts: {}, eventSource: events,
    SlashCommandParser: { commands, addCommandObject(command: Command) { commands[command.name] = command; state.registrations++; } },
    SlashCommand: { fromProps: (command: Command) => command },
  };
  Object.assign(window, { SillyTavern: { getContext: () => context } });
  return {
    state, context, command: () => commands.dymod?.callback(),
    activeListeners: () => [...listeners.values()].reduce((count, set) => count + set.size, 0),
    add(id: string, conflict: boolean) {
      const runner = document.createElement('iframe');
      runner.id = id;
      document.body.append(runner);
      const frame = runner.contentWindow!;
      Object.assign(frame, {
        SillyTavern: { getContext: () => context }, getCurrentCharacterId: () => 'card.png', getCurrentCharacterName: () => 'Card',
        getCharWorldbookNames: () => ({ primary: state.primary, additional: [] }),
        getWorldbookNames: () => state.primary ? [state.primary] : [],
        setCurrentCharLorebooks() {}, getButtonEvent: () => 'button-' + id,
        eventOn: events.on, eventRemoveListener: events.removeListener,
        initializeGlobal(key: string, value: unknown) { Reflect.set(window, key, value); state.publications++; },
        toastr: {
          error(message: string) { state.errors.push(message); },
          warning(message: string) { state.warnings.push(message); },
        },
      });
      const script = frame.document.createElement('script');
      script.type = 'module';
      script.src = (conflict ? '/incompatible' : '') + '/daoyuan-workshop.js';
      frame.document.head.append(script);
    },
  };
}

async function mount(page: Page, id: string) {
  const previous = await page.evaluate(() => window.fixture.state.publications);
  await page.evaluate((id) => window.fixture.add(id, false), id);
  await expect.poll(() => page.evaluate(() => window.fixture.state.publications)).toBe(previous + 1);
}

test.beforeEach(async ({ page }) => {
  await page.route('https://tavern.test/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/daoyuan-workshop-controller.js')) {
      await route.fulfill({ contentType: 'text/javascript', body: controller });
    } else if (path.endsWith('/daoyuan-workshop.js')) {
      await route.fulfill({ contentType: 'text/javascript',
        body: path.startsWith('/incompatible/') ? incompatible : bootstrap });
    } else if (path === '/') {
      await route.fulfill({ contentType: 'text/html', body: '<!doctype html><main id="chat"></main>' });
    } else {
      await route.fulfill({ status: 404 });
    }
  });
  await page.route('https://workshop.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto('https://tavern.test/');
  // Pass setup as a page function so the host's parser, context and event source belong to the page.
  const host = await page.evaluateHandle(setupHost);
  await page.evaluate((fixture) => { window.fixture = fixture; }, host);
});

test('settles a submitted Worldbook edit after its Helper runner is removed', async ({ page }) => {
  await page.route('**/scripts/world-info.js', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: 'export function loadWorldInfo() {} export const worldInfoCache = new Map();',
  }));
  const parent = await page.evaluateHandle(async () => {
    const world: { loadWorldInfo(): void; worldInfoCache: Map<string, unknown> } =
      await import(new URL('/scripts/world-info.js', location.href).href);
    window.fixture.context.loadWorldInfo = world.loadWorldInfo;
    window.fixture.state.primary = null;
    const updates: unknown[] = [];
    window.fixture.context.eventSource.on('worldinfo_updated', (name, data) => {
      if (!document.getElementById('character-runner')) updates.push({ name, data });
    });
    return { updates, cache: world.worldInfoCache };
  });
  let finish!: () => void;
  const response = new Promise<void>((resolve) => { finish = resolve; });
  const edits: unknown[] = [];
  await page.route('**/api/worldinfo/edit', async (route) => {
    edits.push(route.request().postDataJSON());
    await response;
    await route.fulfill({ json: { ok: true } });
  });
  await mount(page, 'character-runner');
  const write = page.evaluate(() => window.__DaoYuanWorkshopTavernBridge__.applyWorldbookWrites.createOrReplaceWorldbook(
    'Managed', [], { render: 'debounced' }, JSON.stringify({ entries: { first: { uid: 1 } } }),
  ));
  try {
    await expect.poll(() => edits.length).toBe(1);
    await page.evaluate(() => document.getElementById('character-runner')!.remove());
    finish();
    await write;
    const submitted = { name: 'Managed', data: { entries: {} } };
    expect(edits).toEqual([submitted]);
    expect(await parent.evaluate(({ updates, cache }) => ({ updates, cached: cache.get('Managed') })))
      .toEqual({ updates: [submitted], cached: submitted.data });
  } finally {
    finish();
  }
});

test('publishes before a single cold read completes and retires the retained facade and slash handler', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const books: string[] = [];
  await page.route('**/api/worldinfo/get', async (route) => {
    books.push((route.request().postDataJSON() as { name: string }).name);
    await pending;
    await route.fulfill({ json: { entries: {} } });
  });
  try {
    await mount(page, 'character-runner');
    await expect.poll(() => books).toEqual(['Book A']);
    release();
    const api = await page.evaluateHandle(() => window.DaoyuanWorkshopAPI);
    expect(await api.evaluate(async (api) => (await api.getEntry()).data.entries)).toEqual([]);
    expect(books).toEqual(['Book A']);
    await page.evaluate(() => {
      document.getElementById('character-runner')!.remove();
      window.fixture.state.primary = null;
    });
    expect(await api.evaluate((api) => api.getEntry().catch((e: { code: string }) => e.code))).toBe('WORKSHOP_API_STALE');
    expect(await api.evaluate((api) => api.getImages().catch((e: { code: string }) => e.code))).toBe('WORKSHOP_API_STALE');
    expect(await page.evaluate(() => window.fixture.activeListeners())).toBe(0);
    await page.evaluate(() => window.fixture.command());
    await expect(page.getByText(/Enable the Workshop script/)).toBeVisible();
    await expect(page.getByRole('dialog').locator('iframe')).toHaveCount(0);
    await page.getByRole('button', { name: 'Close' }).click();

    await mount(page, 'character-runner');
    expect(await api.evaluate(async (api) => (await api.getEntry()).data.entries)).toEqual([]);
    expect(books).toEqual(['Book A']);
    expect(await page.evaluate(() => window.fixture.state.registrations)).toBe(1);
  } finally {
    release();
  }
});

for (const departing of ['global-runner', 'character-runner']) {
  test(`keeps a working command after conflict and removal of ${departing}`, async ({ page }) => {
    await page.evaluate(() => { window.fixture.state.primary = null; });
    await mount(page, 'global-runner');
    await mount(page, 'character-runner');
    await page.evaluate(() => window.fixture.add('conflict', true));
    await expect.poll(() => page.evaluate(() => window.fixture.state.warnings)).toEqual([
      tavernText("The startup script and loaded Workshop have different versions. Check global and character scripts, keep the intended version and channel, save your work, and refresh the Tavern page."),
    ]);
    expect(await page.evaluate(() => window.fixture.state.errors)).toEqual([]);
    await page.evaluate((id) => document.getElementById(id)!.remove(), departing);
    await page.evaluate(() => window.fixture.command());
    await expect(page.locator('iframe[title="DaoYuan Workshop"]')).toHaveCount(1);
    expect(await page.evaluate(() => window.fixture.state.registrations)).toBe(1);
    expect(await page.evaluate(async () => (await window.DaoyuanWorkshopAPI.getEntry()).data.entries)).toEqual([]);
  });
}

// The page's import reports these after the injected script was inserted; the
// notice must name the load failure, not the 20-second ready deadline.
const loadFailureNotice = tavernText("The Workshop controller script could not be downloaded or run. Check your network and script loading, save your work, and refresh the Tavern page to retry.");
const controllerLoadFailures = [
  ['its fetch', (route: Route) => route.fulfill({ status: 404 })],
  ['an imported module’s fetch', (route: Route) => route.fulfill({
    contentType: 'text/javascript',
    body: "import './missing-dependency.js'; export function installWorkshopTavernController() {} export function createWorkshopTavernOwnerBridge() {}",
  })],
  ['its evaluation', (route: Route) => route.fulfill({
    contentType: 'text/javascript',
    body: "throw new Error('controller evaluation failed');",
  })],
] as const;

for (const [failure, respond] of controllerLoadFailures) {
  test(`fails the controller step at once when ${failure} fails`, async ({ page }) => {
    await page.route('**/daoyuan-workshop-controller.js', respond);
    await page.evaluate(() => window.fixture.add('character-runner', false));
    await expect.poll(() => page.evaluate(() => window.fixture.state.errors))
      .toEqual([expect.stringContaining(loadFailureNotice)]);
    expect(await page.evaluate(() => window.fixture.state.publications)).toBe(0);
  });
}

test('hands a pending parent import’s load failure to a live runner after its initiating iframe leaves', async ({ page }) => {
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => { finish = resolve; });
  let imports = 0;
  await page.route('**/daoyuan-workshop-controller.js', async (route) => {
    imports++;
    await gate;
    await route.fulfill({ status: 404 });
  });
  try {
    await page.evaluate(() => {
      window.fixture.state.primary = null;
      window.fixture.add('first', false);
    });
    await expect.poll(() => imports).toBe(1);
    await page.evaluate(() => {
      window.fixture.add('second', false);
      document.getElementById('first')!.remove();
    });
    await expect.poll(() => page.evaluate(() => window.fixture.activeListeners())).toBe(1);
    finish();
    await expect.poll(() => page.evaluate(() => window.fixture.state.errors))
      .toEqual([expect.stringContaining(loadFailureNotice)]);
    expect(await page.evaluate(() => window.fixture.state.publications)).toBe(0);
    expect(imports).toBe(1);
  } finally {
    finish();
  }
});

test('hands a pending parent import to a live runner after its initiating iframe leaves', async ({ page }) => {
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => { finish = resolve; });
  let imports = 0;
  await page.route('**/daoyuan-workshop-controller.js', async (route) => {
    imports++;
    await gate;
    await route.fulfill({ contentType: 'text/javascript', body: controller });
  });
  try {
    await page.evaluate(() => {
      window.fixture.state.primary = null;
      window.fixture.add('first', false);
    });
    await expect.poll(() => imports).toBe(1);
    await page.evaluate(() => {
      window.fixture.add('second', false);
      document.getElementById('first')!.remove();
    });
    // Wait for the second runner's button registration before delivering the import.
    await expect.poll(() => page.evaluate(() => window.fixture.activeListeners())).toBe(1);
    finish();
    await expect.poll(() => page.evaluate(() => window.fixture.state.publications)).toBe(1);
    expect(await page.evaluate(async () => (await window.DaoyuanWorkshopAPI.getEntry()).data.entries)).toEqual([]);
    expect(await page.evaluate(() => window.fixture.state.errors)).toEqual([]);
    expect(await page.evaluate(() => window.fixture.state.warnings)).toEqual([]);
    expect(imports).toBe(1);
  } finally {
    finish();
  }
});
