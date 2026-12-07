import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { build } from 'esbuild';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { z } from 'zod';

type Bindings = { primary: string | null; additional: string[] };
type Owner = {
  rebindWorkshopCharacterWorldbooks(id: string, before: Bindings, after: Bindings): Promise<void>;
  deleteWorldbook(name: string, expected: string): Promise<void>;
};
type Tavern = Window & {
  SillyTavern: { getContext(): {
    characters: { avatar: string }[];
    selectCharacterById(id: number): Promise<void>;
    updateWorldInfoList(): Promise<void>;
    eventSource: {
      on(name: string, listener: (...args: unknown[]) => void): void;
      removeListener(name: string, listener: (...args: unknown[]) => void): void;
    };
  } };
  TavernHelper: {
    getCurrentCharacterId(): string;
    getCharWorldbookNames(which: 'current'): Bindings;
    setCurrentCharLorebooks(bindings: unknown): Promise<void>;
    deleteWorldbook(name: string): Promise<boolean>;
  };
  Ordering: {
    createWorkshopTavernOwnerBridge(source: Window): Owner;
    createSillyTavernWorkshopAdapter(owner: Owner): { scanInstallations(): Promise<{ books: { name: string }[] }> };
  };
  owner: Owner;
  submissions: number;
  older: Promise<unknown>;
};
const fixtureSchema = z.object({
  kind: z.literal('daoyuan-opening-isolated-tavern'), instanceId: z.uuid(),
  url: z.string().regex(/^http:\/\/127\.0\.0\.1:\d+$/u),
});
let fixture: z.infer<typeof fixtureSchema>;
let bundle: string;
test.beforeAll(async ({ request }) => {
  const manifest = process.env.OPENING_TAVERN_FIXTURE;
  if (!manifest) throw new Error('Set OPENING_TAVERN_FIXTURE to an isolated Tavern fixture manifest.');
  fixture = fixtureSchema.parse(JSON.parse(await readFile(manifest, 'utf8')));
  expect(await (await request.get(fixture.url + '/opening-e2e/identity.json')).json()).toEqual({
    kind: fixture.kind, instanceId: fixture.instanceId,
  });
  bundle = (await build({ stdin: { contents: [
    "export { createWorkshopTavernOwnerBridge } from './src/entrypoint/owner-bridge';",
    "export { createSillyTavernWorkshopAdapter } from './src/adapters';",
  ].join('\n'), resolveDir: path.resolve(import.meta.dirname, '..') },
  bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'Ordering' })).outputFiles[0]!.text;
});

async function post(request: APIRequestContext, pathname: string, data: unknown) {
  const { token } = z.object({ token: z.string() }).parse(await (await request.get(fixture.url + '/csrf-token')).json());
  const response = await request.post(fixture.url + pathname, { headers: { 'X-CSRF-Token': token }, data });
  expect(response.ok()).toBe(true);
  return response.json();
}
async function open(page: Page) {
  await page.goto(fixture.url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const host = window as unknown as Tavern;
    return host.TavernHelper && host.SillyTavern.getContext().characters.length > 0;
  });
  await page.evaluate(async () => {
    const ctx = (window as unknown as Tavern).SillyTavern.getContext();
    await ctx.selectCharacterById(0);
    await ctx.updateWorldInfoList();
  });
}
async function attach(page: Page) {
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => {
    const host = window as unknown as Tavern;
    // Project the installed Helper functions into an ordinary same-origin caller.
    const iframe = document.createElement('iframe');
    iframe.hidden = true;
    document.body.append(iframe);
    const source = iframe.contentWindow!;
    const events = host.SillyTavern.getContext().eventSource;
    host.submissions = 0;
    Object.assign(source, host.TavernHelper, { SillyTavern: host.SillyTavern,
      eventOn: events.on.bind(events), eventRemoveListener: events.removeListener.bind(events),
      setCurrentCharLorebooks: (value: unknown) => { host.submissions++; return host.TavernHelper.setCurrentCharLorebooks(value); },
      deleteWorldbook: (name: string) => { host.submissions++; return host.TavernHelper.deleteWorldbook(name); },
    });
    host.owner = host.Ordering.createWorkshopTavernOwnerBridge(source);
  });
}
function mutate(page: Page, name: string, operation: 'bind' | 'delete') {
  return page.evaluate(async ({ name, operation }) => {
    const host = window as unknown as Tavern;
    try {
      if (operation === 'delete') await host.owner.deleteWorldbook(name, '{"entries":{}}');
      else {
        const before = host.TavernHelper.getCharWorldbookNames('current');
        await host.owner.rebindWorkshopCharacterWorldbooks(host.TavernHelper.getCurrentCharacterId(), before,
          { primary: before.primary, additional: [...before.additional, name] });
      }
      return 'confirmed';
    } catch (error) {
      if (error && Reflect.get(Object(error), 'code') === 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT') return 'conflict';
      throw error;
    }
  }, { name, operation });
}
async function holdPost(page: Page, pathname: string) {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const started = page.waitForRequest(r => r.method() === 'POST' && new URL(r.url()).pathname === pathname);
  await page.route('**' + pathname, async route => { await pending; await route.continue(); }, { times: 1 });
  return { started, release, async settle() {
    const response = await (await started).response();
    expect(response, 'the held native request must receive an HTTP outcome').not.toBeNull();
    await response!.finished();
  } };

}

test('an idle stock tab binds with a single native settings POST without Web Locks', async ({ page, request }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
  const name = 'DaoYuan Workshop · ' + randomUUID();
  await post(request, '/api/worldinfo/edit', { name, data: { entries: {} } });
  await open(page); await attach(page);
  let saves = 0;
  page.on('request', r => { if (new URL(r.url()).pathname === '/api/settings/save') saves++; });
  expect(await mutate(page, name, 'bind')).toBe('confirmed');
  expect(saves).toBe(1);
  const id = await page.evaluate(() => (window as unknown as Tavern).TavernHelper.getCurrentCharacterId());
  const raw = await post(request, '/api/settings/get', {});
  const rows = z.array(z.object({ name: z.string(), extraBooks: z.array(z.string()).optional() }))
    .parse(JSON.parse(raw.settings).world_info_settings.world_info.charLore);
  expect(rows.find(row => row.name === id.replace(/\.[^/.]+$/u, ''))?.extraBooks).toContain(name);
});

for (const scenario of ['before attachment', 'in a second native tab'] as const) {
  test('preserves a confirmed binding after the old native POST ' + scenario, async ({ context, page, request }) => {
    const name = 'DaoYuan Workshop · ' + randomUUID();
    await post(request, '/api/worldinfo/edit', { name, data: { entries: {} } });
    await open(page);
    const source = scenario === 'before attachment' ? page : await context.newPage();
    if (source !== page) { await open(source); await attach(page); }
    const readRows = async () => {
      const raw = await post(request, '/api/settings/get', {});
      return z.array(z.looseObject({ name: z.string(), extraBooks: z.array(z.string()).optional() }))
        .parse(JSON.parse(raw.settings).world_info_settings.world_info.charLore ?? []);
    };
    const before = await readRows();
    const avatar = await page.evaluate(() => (window as unknown as Tavern).TavernHelper.getCurrentCharacterId());
    const key = avatar.replace(/\.[^/.]+$/u, '');
    const expected = structuredClone(before);
    const row = expected.find(item => item.name === key);
    if (row) row.extraBooks = [...row.extraBooks ?? [], name];
    else expected.push({ name: key, extraBooks: [name] });

    const old = await holdPost(source, '/api/settings/save');
    await source.evaluate(async () => { (window as unknown as Tavern).older = (await import(new URL('script.js', document.baseURI).href)).saveSettings(); });
    await old.started;
    // Bound the injected fault so a writer that waits for its predecessor can complete.
    const limit = setTimeout(old.release, 10000);
    let outcome;
    try {
      if (source === page) await attach(page);
      outcome = await mutate(page, name, 'bind');
    } finally {
      clearTimeout(limit); old.release(); await old.settle();
      await source.evaluate(() => (window as unknown as Tavern).older);
    }
    if (outcome === 'conflict') {
      expect(await page.evaluate(() => (window as unknown as Tavern).submissions)).toBe(0);
      expect(await readRows()).toEqual(before);
      await open(page); await attach(page);
      expect(await mutate(page, name, 'bind')).toBe('confirmed');
    }
    expect(await readRows()).toEqual(expected);
  });
}

for (const scenario of ['queued in another page', 'evicted before attachment'] as const) {
  test('keeps a confirmed deletion absent after a native edit ' + scenario, async ({ context, page, request }) => {
    const name = 'DaoYuan Workshop · ' + randomUUID();
    const create = () => post(request, '/api/worldinfo/edit', { name, data: { entries: {} } });
    await create(); await open(page);
    const evicted = scenario === 'evicted before attachment';
    const source = evicted ? page : await context.newPage();
    if (!evicted) { await open(source); await attach(page); }
    const old = await holdPost(source, '/api/worldinfo/edit');
    await source.evaluate(async ({ name, evicted }) => {
      const world = await import(new URL('scripts/world-info.js', document.baseURI).href);
      (window as unknown as Tavern).older = world.saveWorldInfo(name, { entries: {} }, evicted);
    }, { name, evicted });
    const limit = setTimeout(old.release, 10000);
    let outcome;
    try {
      if (evicted) {
        await old.started;
        expect(await page.evaluate(n => (window as unknown as Tavern).TavernHelper.deleteWorldbook(n), name)).toBe(true);
        await create(); await attach(page);
      }
      outcome = await mutate(page, name, 'delete');
    } finally {
      clearTimeout(limit); old.release(); await old.settle();
      await source.evaluate(() => (window as unknown as Tavern).older);
    }
    if (outcome === 'conflict') {
      expect(await page.evaluate(() => (window as unknown as Tavern).submissions)).toBe(0);
      await open(page); await attach(page);
      expect(await mutate(page, name, 'delete')).toBe('confirmed');
    }
    const index = (await post(request, '/api/settings/get', {})).world_names;
    const books = await page.evaluate(async () => {
      const host = window as unknown as Tavern;
      return (await host.Ordering.createSillyTavernWorkshopAdapter(host.owner).scanInstallations()).books.map(book => book.name);
    });
    expect({ indexed: index.includes(name), inspected: books.includes(name) }).toEqual({ indexed: false, inspected: false });
  });
}
