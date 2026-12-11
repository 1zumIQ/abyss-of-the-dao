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
  };
  Ordering: {
    createWorkshopTavernOwnerBridge(source: Window): Owner;
    createSillyTavernWorkshopAdapter(owner: Owner): { scanInstallations(): Promise<{ books: { name: string }[] }> };
  };
  owner: Owner;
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
/** Opens Tavern on the first card, or on the card saved as `avatar`. */
async function open(page: Page, avatar?: string) {
  await page.goto(fixture.url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const host = window as unknown as Tavern;
    return host.TavernHelper && host.SillyTavern.getContext().characters.length > 0;
  });
  await page.evaluate(async (avatar) => {
    const ctx = (window as unknown as Tavern).SillyTavern.getContext();
    const character = avatar === undefined ? 0 : ctx.characters.findIndex(card => card.avatar === avatar);
    if (character < 0) throw new Error('The fixture card was not loaded');
    await ctx.selectCharacterById(character);
    await ctx.updateWorldInfoList();
  }, avatar);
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
    Object.assign(source, host.TavernHelper, { SillyTavern: host.SillyTavern,
      eventOn: events.on.bind(events), eventRemoveListener: events.removeListener.bind(events),
    });
    host.owner = host.Ordering.createWorkshopTavernOwnerBridge(source);
  });
}

test('an idle stock tab binds with a single native settings POST without Web Locks', async ({ page, request }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
  const name = 'DaoYuan Workshop · ' + randomUUID();
  await post(request, '/api/worldinfo/edit', { name, data: { entries: {} } });
  await open(page); await attach(page);
  let saves = 0;
  page.on('request', r => { if (new URL(r.url()).pathname === '/api/settings/save') saves++; });
  await page.evaluate(async (bookName) => {
    const host = window as unknown as Tavern;
    const before = host.TavernHelper.getCharWorldbookNames('current');
    await host.owner.rebindWorkshopCharacterWorldbooks(host.TavernHelper.getCurrentCharacterId(), before,
      { primary: before.primary, additional: [...before.additional, bookName] });
  }, name);
  expect(saves).toBe(1);
  const id = await page.evaluate(() => (window as unknown as Tavern).TavernHelper.getCurrentCharacterId());
  const raw = await post(request, '/api/settings/get', {});
  const rows = z.array(z.object({ name: z.string(), extraBooks: z.array(z.string()).optional() }))
    .parse(JSON.parse(raw.settings).world_info_settings.world_info.charLore);
  expect(rows.find(row => row.name === id.replace(/\.[^/.]+$/u, ''))?.extraBooks).toContain(name);
});

/** Binds one more book to the current card, or deletes a book, reporting a refusal as data. */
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
async function createBook(request: APIRequestContext) {
  const name = 'DaoYuan Workshop · ' + randomUUID();
  await post(request, '/api/worldinfo/edit', { name, data: { entries: {} } });
  return name;
}
/** The additional books saved for one card, read from the settings file. */
async function savedAdditional(request: APIRequestContext, page: Page) {
  const avatar = await page.evaluate(() => (window as unknown as Tavern).TavernHelper.getCurrentCharacterId());
  const raw = await post(request, '/api/settings/get', {});
  const rows = z.array(z.looseObject({ name: z.string(), extraBooks: z.array(z.string()).optional() }))
    .parse(JSON.parse(raw.settings).world_info_settings.world_info.charLore ?? []);
  return rows.find(row => row.name === avatar.replace(/\.[^/.]+$/u, ''))?.extraBooks ?? [];
}

test('refuses a binding from a tab whose settings predate another card\'s confirmed binding', async ({ context, page, request }) => {
  const [bookA, bookB] = [await createBook(request), await createBook(request)];
  const { token } = z.object({ token: z.string() }).parse(await (await request.get(fixture.url + '/csrf-token')).json());
  const created = await request.post(fixture.url + '/api/characters/create', {
    headers: { 'X-CSRF-Token': token }, data: { ch_name: 'DaoYuan Order ' + randomUUID() },
  });
  expect(created.ok()).toBe(true);
  const tabB = await context.newPage();
  await open(page); await open(tabB, await created.text());
  await attach(page); await attach(tabB);
  expect(await mutate(tabB, bookB, 'bind')).toBe('confirmed');

  expect(await mutate(page, bookA, 'bind')).toBe('conflict');
  expect(await savedAdditional(request, tabB)).toContain(bookB);
  expect(await savedAdditional(request, page)).not.toContain(bookA);
  // A reloaded tab reads the saved links and binds without removing B's.
  await open(page); await attach(page);
  expect(await mutate(page, bookA, 'bind')).toBe('confirmed');
  expect(await savedAdditional(request, page)).toContain(bookA);
  expect(await savedAdditional(request, tabB)).toContain(bookB);
});

test('keeps a binding confirmed after an earlier native settings POST of the same tab settles', async ({ page, request }) => {
  const name = await createBook(request);
  await open(page); await attach(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const started = page.waitForRequest(r => r.method() === 'POST' && new URL(r.url()).pathname === '/api/settings/save');
  await page.route('**/api/settings/save', async route => { await held; await route.continue(); }, { times: 1 });
  await page.evaluate(async () => {
    (window as unknown as Tavern).older = (await import(new URL('script.js', document.baseURI).href)).saveSettings();
  });
  const older = await started;
  try {
    expect(await mutate(page, name, 'bind')).toBe('conflict');
  } finally { release(); }
  await (await older.response())?.finished();
  await page.evaluate(() => (window as unknown as Tavern).older);

  expect(await mutate(page, name, 'bind')).toBe('confirmed');
  expect(await savedAdditional(request, page)).toContain(name);
});

test('keeps a confirmed deletion absent after a native save queued in the same page settles', async ({ page, request }) => {
  const name = await createBook(request);
  await open(page); await attach(page);
  const queued = page.waitForRequest(r => r.method() === 'POST' && new URL(r.url()).pathname === '/api/worldinfo/edit');
  await page.evaluate(async (name) => {
    const world = await import(new URL('scripts/world-info.js', document.baseURI).href);
    // The editor saves its unchanged document through the stock one-second debounce.
    await world.saveWorldInfo(name, await world.loadWorldInfo(name));
  }, name);

  expect(await mutate(page, name, 'delete')).toBe('confirmed');
  await (await (await queued).response())?.finished();
  const index = (await post(request, '/api/settings/get', {})).world_names;
  const books = await page.evaluate(async () => {
    const host = window as unknown as Tavern;
    return (await host.Ordering.createSillyTavernWorkshopAdapter(host.owner).scanInstallations()).books.map(book => book.name);
  });
  expect({ indexed: index.includes(name), inspected: books.includes(name) }).toEqual({ indexed: false, inspected: false });
});
