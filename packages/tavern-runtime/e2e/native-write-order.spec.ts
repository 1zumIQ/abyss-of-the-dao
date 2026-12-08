import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { build } from 'esbuild';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { z } from 'zod';

type Bindings = { primary: string | null; additional: string[] };
type Owner = {
  rebindWorkshopCharacterWorldbooks(id: string, before: Bindings, after: Bindings): Promise<void>;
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
  };
  owner: Owner;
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
