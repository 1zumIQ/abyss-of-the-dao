import { readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { test, expect as baseExpect, type Page, type Request } from '@playwright/test';
import { z } from 'zod';
import { startBrowserResourceProbe } from '@daoyuan/config/testing/benchmark';
import type { WorkshopTavernSnapshot } from '@daoyuan/domain/tavern';
import type { ScriptInstallTarget } from '../src/entrypoint/__fixtures__/install-scripts-native';
import { answerHelperScriptConsent, expectHelperConsentPending } from './helper-consent';

// Each native step settles within seconds; a stuck step must fail fast with its trace.
const expect = baseExpect.configure({ timeout: 15_000 });
test.use({ locale: 'zh-CN' });
// The delivery process supplies files; this suite verifies the isolated instance before any native write.
const fixtureSchema = z.object({
  kind: z.literal('daoyuan-opening-isolated-tavern'),
  root: z.string(), runtime: z.string(), data: z.string(),
  url: z.string().regex(/^http:\/\/127\.0\.0\.1:\d{2,5}$/u), instanceId: z.uuid(),
});
const inputSchema = z.object({
  entryIds: z.object({ panel: z.string(), tracker: z.string(), worldbook: z.string(), regex: z.string(), mixedScript: z.string() }),
  releases: z.array(z.object({ key: z.string(), entries: z.array(z.object({ entryId: z.string(), content: z.unknown() })) })),
});
let fixture: z.infer<typeof fixtureSchema>;
let inputs: unknown;
let input: z.infer<typeof inputSchema>;
let javascript: string;
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const object = z.record(z.string(), z.json());
type ApplyResult = {
  terminal: { type: string; partial?: boolean; code?: string };
  snapshot: WorkshopTavernSnapshot | null;
  benchmarkStages?: readonly { stage: string; at: number }[];
};
type Harness = { capture(): Promise<WorkshopTavernSnapshot>; apply(target: ScriptInstallTarget): Promise<ApplyResult> };
type TestWindow = Window & {
  ScriptInstallHarness: { createScriptInstallHarness(sourceWindow: () => Window, input: unknown): Harness };
  __scriptInstallHarness: Harness;
  __daoyuanScriptStarts?: { id: string; release: string; at: number }[];
};

test.beforeAll(async () => {
  const manifestPath = process.env.OPENING_TAVERN_FIXTURE;
  const inputsPath = process.env.SCRIPT_INSTALL_FIXTURE;
  if (!manifestPath || !inputsPath) throw new Error('Set OPENING_TAVERN_FIXTURE and SCRIPT_INSTALL_FIXTURE to local fixture JSON paths.');
  fixture = fixtureSchema.parse(JSON.parse(await readFile(manifestPath, 'utf8')));
  const fixtureRoot = await realpath(fixture.root);
  if (!path.basename(fixtureRoot).startsWith('daoyuan-opening-tavern-')
    || path.resolve(fixture.runtime) !== path.join(fixture.root, 'runtime')
    || path.resolve(fixture.data) !== path.join(fixture.root, 'data')) {
    throw new Error('Expected an isolated opening fixture.');
  }
  inputs = JSON.parse(await readFile(inputsPath, 'utf8'));
  input = inputSchema.parse(inputs);
  const bundle = await build({ absWorkingDir: packageRoot, entryPoints: [path.join(packageRoot, 'src/entrypoint/__fixtures__/install-scripts-native.ts')], bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'ScriptInstallHarness', target: 'es2022' });
  javascript = bundle.outputFiles[0]!.text;
});

async function post(page: Page, endpoint: string, body: unknown) {
  const token = z.object({ token: z.string() }).parse(await (await page.request.get(`${fixture.url}/csrf-token`)).json()).token;
  const response = await page.request.post(`${fixture.url}${endpoint}`, { headers: { 'X-CSRF-Token': token }, data: body });
  expect(response.ok(), `${endpoint}: ${response.status()}`).toBe(true);
  return response.json() as Promise<unknown>;
}

function nativeScript(id: string, name: string, extra: Record<string, unknown> = {}) {
  return { type: 'script', enabled: true, name, id, content: `console.info(${JSON.stringify(name)});`, info: '',
    button: { enabled: true, buttons: [] }, data: {}, export_with: { data: true, button: true }, ...extra };
}

async function importCard(page: Page, name: string, tavernHelper: Record<string, unknown> | null, extensions: Record<string, unknown> = {}) {
  const card = { spec: 'chara_card_v2', spec_version: '2.0', name, description: '', personality: '', scenario: '', first_mes: `Hello from ${name}`, mes_example: '',
    data: { name, description: '', personality: '', scenario: '', first_mes: `Hello from ${name}`, mes_example: '', creator_notes: '', system_prompt: '',
      post_history_instructions: '', alternate_greetings: [], tags: [], creator: 'DaoYuan acceptance', character_version: '1',
      extensions: { talkativeness: '0.5', fav: false, world: '', depth_prompt: { prompt: '', depth: 4, role: 'system' }, ...(tavernHelper ? { tavern_helper: tavernHelper } : {}), ...extensions } } };
  const token = z.object({ token: z.string() }).parse(await (await page.request.get(`${fixture.url}/csrf-token`)).json()).token;
  const imported = await page.request.post(`${fixture.url}/api/characters/import`, { headers: { 'X-CSRF-Token': token }, multipart: { file_type: 'json', avatar: { name: 'script-install.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(card)) } } });
  expect(imported.ok()).toBe(true);
  const fileName = z.object({ file_name: z.string() }).parse(await imported.json()).file_name;
  return fileName.endsWith('.png') ? fileName : `${fileName}.png`;
}

async function stored(page: Page, avatar: string) {
  const card = object.parse(await post(page, '/api/characters/get', { avatar_url: avatar }));
  return object.parse(object.parse(object.parse(card.data).extensions).tavern_helper);
}

const storedScripts = async (page: Page, avatar: string) => z.array(object).parse((await stored(page, avatar)).scripts);

/** Script IDs whose Helper iframe currently exists, i.e. that Helper is running. */
async function running(page: Page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('iframe'))
    .filter(frame => frame.id.startsWith('TH-script--')).map(frame => frame.id.split('--').at(-1)!).sort());
}

async function selectCharacter(page: Page, avatar: string) {
  await page.evaluate(async avatar => {
    const context = Reflect.get(window, 'SillyTavern').getContext();
    await context.selectCharacterById(context.characters.findIndex((character: { avatar: string }) => character.avatar === avatar));
  }, avatar);
}

const realmId = '0b6c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4';
async function connect(page: Page) {
  await page.waitForFunction(id => Array.from(document.querySelectorAll('iframe')).some(frame => {
    try { return frame.id.endsWith(`--${id}`) && typeof Reflect.get(frame.contentWindow!, 'getScriptTrees') === 'function'; } catch { return false; }
  }), realmId, { timeout: 30_000 });
  if (!await page.evaluate(() => 'ScriptInstallHarness' in window)) await page.addScriptTag({ content: javascript });
  await page.evaluate(({ inputs, realmId }) => {
    const realm = () => {
      const frame = Array.from(document.querySelectorAll('iframe')).find(candidate => candidate.id.endsWith(`--${realmId}`));
      if (!frame?.contentWindow) throw new Error('Native JS-Slash-Runner script realm unavailable');
      return frame.contentWindow;
    };
    const target = window as unknown as TestWindow;
    target.__scriptInstallHarness = target.ScriptInstallHarness.createScriptInstallHarness(realm, inputs);
  }, { inputs, realmId });
}

/**
 * Waits until SillyTavern's loaded card and the stored card agree, twice in a
 * row. The owner refuses a write while Helper's own save is in flight by design.
 */
async function settled(page: Page) {
  const synchronized = () => page.evaluate(async () => {
    const context = Reflect.get(window, 'SillyTavern').getContext();
    const loaded = context.characters[context.characterId];
    const response = await fetch('/api/characters/get', { method: 'POST', headers: context.getRequestHeaders(),
      body: JSON.stringify({ avatar_url: loaded.avatar }) });
    const card = await response.json() as { data: { extensions: { tavern_helper?: { scripts?: unknown } } } };
    return Reflect.get(window, '_').isEqual(card.data.extensions.tavern_helper?.scripts, loaded.data.extensions.tavern_helper?.scripts);
  });
  await expect.poll(synchronized).toBe(true);
  await page.waitForTimeout(500);
  await expect.poll(synchronized).toBe(true);
}

const capture = (page: Page) => page.evaluate(() => (window as unknown as TestWindow).__scriptInstallHarness.capture());
async function apply(page: Page, target: ScriptInstallTarget) {
  await settled(page);
  return page.evaluate(target => (window as unknown as TestWindow).__scriptInstallHarness.apply(target), target);
}
const starts = (page: Page) => page.evaluate(() => (window as unknown as TestWindow).__daoyuanScriptStarts ?? []);
/**
 * Absolute response end of the latest `merge-attributes` write, from Resource
 * Timing of the page and its same-origin frames (the owner bridge fetches
 * through its script realm).
 */
const lastMergeResponseEnd = (page: Page) => page.evaluate(() => {
  const realms = [window, ...Array.from(document.querySelectorAll('iframe'), frame => frame.contentWindow)];
  const ends = realms.flatMap(realm => {
    try {
      return (realm!.performance.getEntriesByType('resource') as PerformanceResourceTiming[])
        .filter(entry => entry.name.endsWith('/api/characters/merge-attributes'))
        .map(entry => realm!.performance.timeOrigin + entry.responseEnd);
    } catch { return []; }
  });
  return ends.length === 0 ? null : Math.max(...ends);
});

const expectApplied = (result: ApplyResult) => {
  expect(result.terminal, JSON.stringify(result.terminal)).toMatchObject({ type: 'result', partial: false });
};

function signed(key: string, entryId: string) {
  return object.parse(input.releases.find(item => item.key === key)!.entries.find(item => item.entryId === entryId)!.content);
}
/** Helper's own runtime state (`data`, `info`, buttons) may change after start; everything else is the signed body. */
function withoutRuntimeState({ data: _data, info: _info, button, ...script }: Record<string, unknown>) {
  return { ...script, buttonEnabled: object.parse(button).enabled };
}
const expectSignedBody = (actual: Record<string, unknown> | undefined, key: string, entryId: string, id: string, enabled: boolean) => {
  expect(actual && withoutRuntimeState(actual)).toEqual(withoutRuntimeState({ type: 'script', id, ...signed(key, entryId), enabled }));
};

/** Opens the card with the Workshop realm running; `allowRegexes` stands for the user's earlier consent to its scoped Regexes. */
async function openCard(page: Page, avatar: string, allowRegexes: boolean) {
  await page.goto(fixture.url);
  await page.waitForFunction(avatar => {
    const context = Reflect.get(window, 'SillyTavern')?.getContext?.();
    return Reflect.get(window, 'TavernHelper') && context?.characters.some((character: { avatar: string }) => character.avatar === avatar);
  }, avatar);
  await page.evaluate(async ({ avatar, realm, allowRegexes }) => {
    const context = Reflect.get(window, 'SillyTavern').getContext();
    if (allowRegexes) {
      const regex = await import(new URL('/scripts/extensions/regex/engine.js', location.href).href);
      regex.allowScopedScripts(context.characters.find((character: { avatar: string }) => character.avatar === avatar));
    }
    const helper = Reflect.get(window, 'TavernHelper');
    helper.replaceScriptTrees([...helper.getScriptTrees({ type: 'global' }).filter((tree: { name: string }) => (
      tree.name !== realm.name && tree.name !== 'Imported global')), realm], { type: 'global' });
  }, { avatar, realm: nativeScript(realmId, 'Workshop realm', { content: '' }), allowRegexes });
  await selectCharacter(page, avatar);
  await connect(page);
}

/** The mixed package with its Regex and Worldbook on and its script off, so Helper asks no consent. */
function mixedWithoutScript(): ScriptInstallTarget {
  const { worldbook, regex, mixedScript } = input.entryIds;
  return [{ release: 'mixed@1.0.0', entries: [worldbook, regex, mixedScript].map(entryId => ({
    entryId, enabled: entryId !== mixedScript, body: 'restore-signed' as const,
  })) }];
}

/**
 * The page's requests from now on, in order, as apply steps: a character
 * Regex or script write, a Worldbook write, a durable card read and a chat
 * load, which only a chat reload sends.
 */
function observeSteps(page: Page) {
  const steps: string[] = [];
  const settings: string[] = [];
  const observe = (request: Request) => {
    if (request.method() !== 'POST') return;
    const { pathname } = new URL(request.url());
    if (pathname === '/api/settings/get' || pathname === '/api/settings/save') {
      settings.push(pathname);
    } else if (pathname === '/api/characters/merge-attributes') {
      const extensions = object.parse(object.parse(object.parse(request.postDataJSON()).data).extensions);
      if (extensions.regex_scripts !== undefined) steps.push('regex');
      if (extensions.tavern_helper !== undefined) steps.push('scripts');
    } else if (pathname === '/api/characters/edit') {
      steps.push('character-form');
    } else if (pathname === '/api/worldinfo/edit') {
      steps.push('worldbook');
    } else if (pathname === '/api/characters/get') {
      steps.push('readback');
    } else if (pathname === '/api/chats/get') {
      steps.push('chat-load');
    }
  };
  page.on('request', observe);
  return { steps, settings, stop: () => { page.off('request', observe); } };
}

/** Check the whole write order and any delayed reload after the visible result. */
async function expectRefresh(page: Page, observed: ReturnType<typeof observeSteps>, mode: 'consent' | 'redisplay') {
  const writes = ['regex', 'scripts', 'worldbook'];
  await page.waitForTimeout(1_100);
  observed.stop();
  const { steps } = observed;
  expect(steps.filter(step => step === 'chat-load')).toHaveLength(mode === 'consent' ? 1 : 0);
  const written = steps.filter(step => writes.includes(step));
  expect(written.filter((step, index) => step !== written[index - 1]), steps.join(' ')).toEqual(writes);
  const refresh = mode === 'consent' ? steps.indexOf('chat-load') : steps.length;
  const lastWrite = Math.max(...writes.map(step => steps.lastIndexOf(step)));
  expect(refresh, steps.join(' ')).toBeGreaterThan(lastWrite);
  expect(steps.slice(lastWrite + 1, refresh), steps.join(' ')).toContain('readback');
}

/** The text of every message the chat shows. */
const shownMessages = (page: Page) => page.evaluate(() => Array.from(
  document.querySelectorAll('#chat .mes .mes_text'), element => element.textContent?.trim() ?? '',
));
const allowsCardRegexes = (page: Page, avatar: string) => page.evaluate(avatar => (
  Reflect.get(window, 'SillyTavern').getContext().extensionSettings.character_allowed_regex?.includes(avatar) === true
), avatar);

test('first installation keeps its scripts and unsaved chat messages through a busy chat save, the native Worldbook binding save and the chat refresh', async ({ page }) => {
  test.setTimeout(300_000);
  expect(await (await page.request.get(`${fixture.url}/opening-e2e/identity.json`)).json()).toEqual({ kind: fixture.kind, instanceId: fixture.instanceId });
  const avatar = await importCard(page, `Disabled script install ${Date.now()}`, { scripts: [], variables: {} });
  await page.goto(fixture.url);
  await page.waitForFunction(avatar => {
    const context = Reflect.get(window, 'SillyTavern')?.getContext?.();
    return Reflect.get(window, 'TavernHelper') && context?.characters.some((character: { avatar: string }) => character.avatar === avatar);
  }, avatar);
  await page.evaluate(async ({ avatar, realm }) => {
    const context = Reflect.get(window, 'SillyTavern').getContext();
    const regex = await import(new URL('/scripts/extensions/regex/engine.js', location.href).href);
    regex.allowScopedScripts(context.characters.find((character: { avatar: string }) => character.avatar === avatar));
    Reflect.get(window, 'TavernHelper').replaceScriptTrees([realm], { type: 'global' });
  }, { avatar, realm: nativeScript(realmId, 'Workshop realm', { content: '' }) });
  await selectCharacter(page, avatar);
  await connect(page);

  const { worldbook, regex, mixedScript } = input.entryIds;
  // SillyTavern refuses a character selection while a chat save runs and says so in a toast.
  await page.evaluate(() => {
    const notices: string[] = [];
    Reflect.set(window, 'workshopE2eNotices', notices);
    new MutationObserver(() => {
      for (const toast of document.querySelectorAll('.toast-message')) notices.push(toast.textContent ?? '');
    }).observe(document.body, { childList: true, subtree: true });
  });
  const chatMessages = ['Workshop acceptance message B', 'Workshop acceptance message C'] as const;
  let releaseChatSave!: () => void;
  const heldChatSave = new Promise<void>(resolve => { releaseChatSave = resolve; });
  let scriptWrites = 0;
  await page.route('**/api/chats/save', async route => {
    await heldChatSave;
    await route.continue();
  });
  await page.route('**/api/characters/merge-attributes', async route => {
    const body = object.parse(route.request().postDataJSON());
    if (object.parse(object.parse(body.data).extensions).tavern_helper !== undefined) {
      scriptWrites += 1;
      // Start an actual native chat save after Regex has finished, carrying
      // message B, which is not stored yet. It stays in flight for the rest of
      // the installation. The verified result can be published immediately,
      // but the chat refresh still waits for the native save.
      await Promise.all([
        page.waitForRequest('**/api/chats/save'),
        page.evaluate(message => {
          const context = Reflect.get(window, 'SillyTavern').getContext();
          context.chat.push({ name: context.name1, is_user: true, mes: message, send_date: Date.now(), extra: {} });
          void context.saveChat();
        }, chatMessages[0]),
      ]);
    }
    await route.continue();
  });
  const observed = observeSteps(page);
  let installed: ApplyResult | undefined;
  const heldChatSaveLanded = page.waitForResponse(response => new URL(response.url()).pathname === '/api/chats/save');
  heldChatSaveLanded.catch(() => undefined);
  try {
    installed = await apply(page, [{
      release: 'mixed@1.0.0',
      entries: [worldbook, regex, mixedScript].map(entryId => ({
        entryId, enabled: entryId === worldbook, body: 'restore-signed' as const,
      })),
    }]);
    // The verified result is out; the refresh waits while the save is in flight.
    await page.waitForTimeout(1_000);
    expect(observed.steps).not.toContain('chat-load');
  } finally {
    releaseChatSave();
  }
  expect((await heldChatSaveLanded).ok()).toBe(true);
  // Repaint the live chat, including B, without a chat load or its settings save.
  await expect.poll(() => shownMessages(page)).toContain(chatMessages[0]);
  await expectRefresh(page, observed, 'redisplay');
  const indexRead = observed.settings.indexOf('/api/settings/get');
  expect(observed.settings.slice(indexRead)).toEqual([
    '/api/settings/get', // Preflight
    '/api/settings/get', // Last-moment name collision check
    '/api/settings/get', // Native list reload
    '/api/settings/get', // Fresh links after the list reload, before the whole-file save
    '/api/settings/save',
    '/api/settings/get', // Binding confirmation and final verification
  ]);
  // The page still holds B, so the next save stores it beside C.
  await page.evaluate(async message => {
    const context = Reflect.get(window, 'SillyTavern').getContext();
    context.chat.push({ name: context.name1, is_user: true, mes: message, send_date: Date.now(), extra: {} });
    await context.saveChat();
  }, chatMessages[1]);
  const card = object.parse(await post(page, '/api/characters/get', { avatar_url: avatar }));
  const savedChat = z.array(z.object({ mes: z.string().optional() })).parse(
    await post(page, '/api/chats/get', { ch_name: card.name, file_name: card.chat, avatar_url: avatar }),
  );
  expect(savedChat.map(({ mes }) => mes)).toEqual(expect.arrayContaining([...chatMessages]));
  const notices: string[] = await page.evaluate(() => Reflect.get(window, 'workshopE2eNotices'));
  expect(notices.filter(text => /still saving|仍在保存中/u.test(text))).toEqual([]);
  if (!installed) throw new TypeError('Native install did not produce a result');
  expectApplied(installed);
  expect(scriptWrites).toBe(1);
  expect(observed.steps).not.toContain('character-form');
  await settled(page);
  const id = installed.snapshot!.scripts.find(item => item.managed?.entryId === mixedScript)!.script.id;
  expectSignedBody((await storedScripts(page, avatar)).find(item => item.id === id), 'mixed@1.0.0', mixedScript, id, false);
  await page.reload();
  expectSignedBody((await storedScripts(page, avatar)).find(item => item.id === id), 'mixed@1.0.0', mixedScript, id, false);
});

test('a Regex install and its removal each end with one chat refresh that re-renders shown messages and asks first-time consent', async ({ page }) => {
  test.setTimeout(300_000);
  expect(await (await page.request.get(`${fixture.url}/opening-e2e/identity.json`)).json()).toEqual({ kind: fixture.kind, instanceId: fixture.instanceId });
  // A card without Regexes, so SillyTavern has never asked about them.
  const avatar = await importCard(page, `Regex refresh ${Date.now()}`, { scripts: [], variables: {} });
  await openCard(page, avatar, false);
  // Replies the package's Regex rewrites on display, shown before it is installed.
  const replies = ['[MIXED] first reply', '[MIXED] second reply'] as const;
  await page.evaluate(async replies => {
    const context = Reflect.get(window, 'SillyTavern').getContext();
    for (const mes of replies) context.chat.push({ name: context.name2, is_user: false, mes, send_date: Date.now(), extra: {} });
    await context.saveChat();
    await context.reloadCurrentChat();
  }, replies);
  const shownReplies = async () => (await shownMessages(page)).filter(text => text.endsWith(' reply'));
  await expect.poll(shownReplies).toEqual([...replies]);
  expect(await allowsCardRegexes(page, avatar)).toBe(false);

  // When the refresh loads the chat, everything the apply wrote is stored.
  let storedAtRefresh: { regexes: unknown[]; scripts: unknown[] } | undefined;
  await page.route('**/api/chats/get', async route => {
    storedAtRefresh ??= { regexes: await storedRegexes(page, avatar), scripts: await storedScripts(page, avatar) };
    await route.continue();
  });
  const installation = observeSteps(page);
  const installed = await apply(page, mixedWithoutScript());
  expectApplied(installed);
  // The refresh's chat load asks for consent to the card's first Regex.
  const consent = page.locator('dialog.popup[open]').filter({ has: page.locator('[data-i18n="This character has embedded regex script(s)."]') });
  await expect(consent).toBeVisible();
  await expectRefresh(page, installation, 'consent');
  expect(storedAtRefresh?.regexes).toHaveLength(1);
  expect(storedAtRefresh?.scripts).toHaveLength(1);
  await page.unroute('**/api/chats/get');
  await expect.poll(shownReplies).toEqual([...replies]);
  // Allowing them keeps the choice and shows every reply rewritten. As when
  // SillyTavern opens such a card itself, that takes its one consent reload
  // (which its reload lock would skip during the refresh, so the owner runs
  // it), and nothing is written.
  const consented = observeSteps(page);
  await consent.locator('.popup-button-ok').click();
  await expect(consent).not.toBeVisible();
  await expect.poll(() => allowsCardRegexes(page, avatar)).toBe(true);
  await expect.poll(shownReplies).toEqual(replies.map(reply => reply.replace('[MIXED]', 'mixed-1.0.0')));
  await page.waitForTimeout(1_000);
  consented.stop();
  expect(consented.steps.filter(step => step !== 'readback')).toEqual(['chat-load']);

  // Removal re-renders the same replies without the Regex.
  const removal = observeSteps(page);
  expectApplied(await apply(page, []));
  await expect.poll(shownReplies).toEqual([...replies]);
  await expectRefresh(page, removal, 'redisplay');
  expect(await storedRegexes(page, avatar)).toEqual([]);
  expect(await allowsCardRegexes(page, avatar)).toBe(true);
});

test('after a Regex install the native Regex panel lists every row, so reordering it keeps the installed Regex', async ({ page }) => {
  test.setTimeout(300_000);
  expect(await (await page.request.get(`${fixture.url}/opening-e2e/identity.json`)).json()).toEqual({ kind: fixture.kind, instanceId: fixture.instanceId });
  const scoped = (id: string, name: string) => ({
    id, scriptName: name, findRegex: `/${name}/gu`, replaceString: name.toLowerCase(), trimStrings: [], placement: [2],
    disabled: false, markdownOnly: true, promptOnly: false, runOnEdit: true, substituteRegex: 0, minDepth: null, maxDepth: null,
  });
  const a = scoped('6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c01', 'ALPHA');
  const b = scoped('6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c02', 'BETA');
  const avatar = await importCard(page, `Regex panel ${Date.now()}`, { scripts: [], variables: {} }, { regex_scripts: [a, b] });
  await openCard(page, avatar, true);
  const panelRows = () => page.evaluate(() => Array.from(
    document.querySelectorAll('#saved_scoped_scripts > .regex-script-label'), row => row.id,
  ));
  await expect.poll(panelRows).toEqual([a.id, b.id]);

  const installation = observeSteps(page);
  expectApplied(await apply(page, mixedWithoutScript()));
  const installedIds = (await storedRegexes(page, avatar)).map(regex => regex.id);
  expect(installedIds.slice(0, 2)).toEqual([a.id, b.id]);
  expect(installedIds).toHaveLength(3);
  const c = installedIds[2]!;
  await expect.poll(panelRows).toEqual([a.id, b.id, c]);
  await expectRefresh(page, installation, 'redisplay');

  // Dragging B above A ends in the panel's sortable stop handler, which
  // stores the rows the panel shows in their new order.
  await page.evaluate(({ first, second }) => {
    const list = document.querySelector('#saved_scoped_scripts')!;
    list.insertBefore(document.getElementById(second)!, document.getElementById(first));
    const jquery = Reflect.get(window, '$') as (selector: string) => { sortable(method: 'option', name: 'stop'): (this: Element) => Promise<void> };
    void jquery('#saved_scoped_scripts').sortable('option', 'stop').call(list);
  }, { first: a.id, second: b.id });
  await expect.poll(async () => (await storedRegexes(page, avatar)).map(regex => regex.id)).toEqual([b.id, a.id, c]);
  await expect.poll(panelRows).toEqual([b.id, a.id, c]);
});

test('native Tavern Helper installs, switches, upgrades, restores and removes package scripts', async ({ page }, info) => {
  test.setTimeout(300_000);
  expect(await (await page.request.get(`${fixture.url}/opening-e2e/identity.json`)).json()).toEqual({ kind: fixture.kind, instanceId: fixture.instanceId });
  const { panel, tracker, worldbook, regex, mixedScript } = input.entryIds;
  const unrelatedId = '5f0b3c1d-2e4a-4b6c-8d0e-1f2a3b4c5d61';
  const foldedId = '5f0b3c1d-2e4a-4b6c-8d0e-1f2a3b4c5d62';
  // A field this Helper build does not know, stored on the card before Helper loads it.
  const unrelated = nativeScript(unrelatedId, 'Player notes', { data: { notes: ['keep'] }, future_field: { keep: true } });
  const folder = { type: 'folder', enabled: true, name: 'Tools', id: '5f0b3c1d-2e4a-4b6c-8d0e-1f2a3b4c5d63', icon: 'fa-solid fa-folder', color: '#e18a24',
    scripts: [nativeScript(foldedId, 'Folded tool')] };
  const stamp = Date.now();
  // Run-unique names and avatars keep Helper's consent prompt reachable on the shared fixture.
  const mainName = `Script install ${stamp}`;
  const switchedOffName = `Script switch off ${stamp}`;
  const main = await importCard(page, mainName, { scripts: [unrelated, folder], variables: { affection: 3 } });
  const other = await importCard(page, `Script switch ${stamp}`, null);
  const switchedOff = await importCard(page, switchedOffName, { scripts: [nativeScript('5f0b3c1d-2e4a-4b6c-8d0e-1f2a3b4c5d64', 'Declined')] });
  expect((await storedScripts(page, main))[0]).toEqual(unrelated);

  await page.goto(fixture.url);
  await page.waitForFunction(avatars => {
    const context = Reflect.get(window, 'SillyTavern')?.getContext?.();
    return avatars.every(avatar => context?.characters.some((character: { avatar: string }) => character.avatar === avatar)) && Reflect.get(window, 'TavernHelper');
  }, [main, other, switchedOff], { timeout: 30_000 });
  // The Scripts runtime runs inside a Helper script realm; a global script supplies one independent of the character switch.
  // Global scripts persist in the fixture's settings; earlier runs leave only these two names.
  await page.evaluate(realm => {
    const helper = Reflect.get(window, 'TavernHelper');
    helper.replaceScriptTrees([...helper.getScriptTrees({ type: 'global' }).filter((tree: { name: string }) => (
      tree.name !== realm.name && tree.name !== 'Imported global')), realm], { type: 'global' });
  }, nativeScript(realmId, 'Workshop realm', { content: '' }));
  // Like the creator acceptance, the user has allowed this card's scoped Regex. Otherwise the
  // first Regex install's chat refresh opens SillyTavern's embedded-Regex confirmation.
  await page.evaluate(async avatar => {
    const context = Reflect.get(window, 'SillyTavern').getContext();
    const regex: { allowScopedScripts(character: unknown): void } = await import(new URL('/scripts/extensions/regex/engine.js', location.href).href);
    regex.allowScopedScripts(context.characters.find((character: { avatar: string }) => character.avatar === avatar));
  }, main);
  await expectHelperConsentPending(page, { avatar: main, name: mainName });
  await expectHelperConsentPending(page, { avatar: switchedOff, name: switchedOffName });
  await selectCharacter(page, main);
  await answerHelperScriptConsent(page, { avatar: main, name: mainName }, 'confirm');
  await connect(page);
  await expect.poll(() => running(page)).toEqual([foldedId, realmId, unrelatedId].sort());

  const initial = await capture(page);
  expect(initial.coverage).toMatchObject({ characterScripts: true, scriptExecution: true });
  expect(initial.environment.scriptExecution).toEqual({ characterEnabled: true });
  expect(initial.scripts.map(item => [item.script.id, item.managed])).toEqual([[unrelatedId, null]]);

  // First installation: a script-only runtime package and a mixed package together.
  const resourceProbe = await startBrowserResourceProbe(page);
  const installStartedAt = performance.now();
  let installed: ApplyResult | undefined;
  try {
    installed = await apply(page, [
      { release: 'scripts@1.0.0', entries: [{ entryId: panel, enabled: true, body: 'restore-signed' }, { entryId: tracker, enabled: false, body: 'restore-signed' }] },
      { release: 'mixed@1.0.0', entries: [worldbook, regex, mixedScript].map(entryId => ({ entryId, enabled: true, body: 'restore-signed' as const })) },
    ]);
  } finally {
    // Only a benchmark run samples resources and records this evidence.
    const resources = await resourceProbe.stop();
    if (resources) {
      const evidencePath = info.outputPath('native-install-resources.json');
      await writeFile(evidencePath, JSON.stringify({
        browserVersion: page.context().browser()?.version() ?? null,
        dataNode: process.env.DAOYUAN_BENCHMARK_DATA_NODE ?? 'current',
        dataSnapshot: process.env.DAOYUAN_BENCHMARK_DATA_SNAPSHOT ?? null,
        codeCommit: process.env.DAOYUAN_BENCHMARK_CURRENT_COMMIT ?? null,
        operationMs: performance.now() - installStartedAt,
        stages: installed?.benchmarkStages ?? null,
        resources,
      }, null, 2));
    }
  }
  if (!installed) throw new TypeError('Native install did not produce a result');
  expectApplied(installed);
  if (process.env.DAOYUAN_BENCHMARK === 'true') return;
  const installWrite = await lastMergeResponseEnd(page);
  const ids = Object.fromEntries(installed.snapshot!.scripts.filter(item => item.managed).map(item => [item.managed!.entryId, item.script.id]));
  expect(Object.keys(ids).sort()).toEqual([panel, tracker, mixedScript].sort());
  expect(Object.values(ids)).not.toContain(unrelatedId);
  const afterInstall = await storedScripts(page, main);
  expect(afterInstall.slice(0, 2).map(item => item.id)).toEqual([unrelatedId, folder.id]);
  expect(afterInstall[1]).toEqual(folder);
  expectSignedBody(afterInstall.find(item => item.id === ids[panel]), 'scripts@1.0.0', panel, ids[panel]!, true);
  expectSignedBody(afterInstall.find(item => item.id === ids[tracker]), 'scripts@1.0.0', tracker, ids[tracker]!, false);
  expectSignedBody(afterInstall.find(item => item.id === ids[mixedScript]), 'mixed@1.0.0', mixedScript, ids[mixedScript]!, true);
  // Helper runs the enabled scripts, and only after their durable write.
  await expect.poll(() => running(page)).toEqual([foldedId, realmId, unrelatedId, ids[panel]!, ids[mixedScript]!].sort());
  const firstStarts = (await starts(page)).filter(item => item.id === ids[panel] || item.id === ids[mixedScript]);
  expect(firstStarts.map(item => item.id).sort()).toEqual([ids[panel]!, ids[mixedScript]!].sort());
  if (installWrite !== null) for (const start of firstStarts) expect(start.at).toBeGreaterThan(installWrite);
  // Startup changes to `data` and buttons persist through Helper and remain local changes of the managed entry.
  await expect.poll(async () => (await storedScripts(page, main)).find(item => item.id === ids[panel])?.data)
    .toEqual({ ...object.parse(signed('scripts@1.0.0', panel).data), startup: { release: '1.0.0' } });
  expect((await storedScripts(page, main)).find(item => item.id === ids[panel])?.button).toEqual({ enabled: true, buttons: [{ name: 'Started 1.0.0', visible: true }] });
  const helperSaved = await storedScripts(page, main);
  // Helper's own save re-serializes its store, dropping fields its schema does not know.
  expect(helperSaved[0]).toEqual(Object.fromEntries(Object.entries(unrelated).filter(([key]) => key !== 'future_field')));
  expect((await stored(page, main)).variables).toEqual({ affection: 3 });
  const local = await capture(page);
  expect(local.scripts.find(item => item.managed?.entryId === panel)?.script.data).toMatchObject({ startup: { release: '1.0.0' } });

  // Same-release switch: preserve-current keeps code, buttons and local data.
  const switched = await apply(page, [
    { release: 'scripts@1.0.0', entries: [{ entryId: panel, enabled: false, body: 'preserve-current' }, { entryId: tracker, enabled: true, body: 'preserve-current' }] },
    { release: 'mixed@1.0.0', entries: [worldbook, regex, mixedScript].map(entryId => ({ entryId, enabled: true, body: 'preserve-current' as const })) },
  ]);
  expectApplied(switched);
  const afterSwitch = (await storedScripts(page, main)).find(item => item.id === ids[panel]);
  expect(afterSwitch).toMatchObject({ enabled: false, data: { startup: { release: '1.0.0' } }, button: { buttons: [{ name: 'Started 1.0.0', visible: true }] } });
  await expect.poll(() => running(page)).toEqual([foldedId, realmId, unrelatedId, ids[tracker]!, ids[mixedScript]!].sort());

  // Upgrade, downgrade and explicit restore replace code, buttons and data under the same host IDs.
  for (const [key, release] of [['scripts@1.1.0', '1.1.0'], ['scripts@1.0.0', '1.0.0']] as const) {
    const changed = await apply(page, [
      { release: key, entries: [{ entryId: panel, enabled: true, body: 'restore-signed' }, { entryId: tracker, enabled: true, body: 'restore-signed' }] },
      { release: 'mixed@1.0.0', entries: [worldbook, regex, mixedScript].map(entryId => ({ entryId, enabled: true, body: 'preserve-current' as const })) },
    ]);
    expectApplied(changed);
    const write = await lastMergeResponseEnd(page);
    const scripts = await storedScripts(page, main);
    expectSignedBody(scripts.find(item => item.id === ids[panel]), key, panel, ids[panel]!, true);
    expectSignedBody(scripts.find(item => item.id === ids[tracker]), key, tracker, ids[tracker]!, true);
    if (write !== null) await expect.poll(async () => (await starts(page)).filter(item => item.id === ids[panel] && item.release === release && item.at > write).length).toBe(1);
    await expect.poll(async () => (await storedScripts(page, main)).find(item => item.id === ids[panel])?.data)
      .toEqual({ ...object.parse(signed(key, panel).data), startup: { release } });
  }
  await page.evaluate(id => {
    const helper = Reflect.get(window, 'TavernHelper');
    helper.updateScriptTreesWith((trees: { id: string; content: string }[]) => trees.map(tree => tree.id === id ? { ...tree, content: 'console.info("edited");' } : tree), { type: 'character' });
  }, ids[panel]!);
  await expect.poll(async () => (await storedScripts(page, main)).find(item => item.id === ids[panel])?.content).toBe('console.info("edited");');
  expect((await capture(page)).scripts.find(item => item.managed?.entryId === panel)?.script.content).toBe('console.info("edited");');
  const restored = await apply(page, [
    { release: 'scripts@1.0.0', entries: [{ entryId: panel, enabled: true, body: 'restore-signed' }, { entryId: tracker, enabled: true, body: 'preserve-current' }] },
    { release: 'mixed@1.0.0', entries: [worldbook, regex, mixedScript].map(entryId => ({ entryId, enabled: true, body: 'preserve-current' as const })) },
  ]);
  expectApplied(restored);
  expectSignedBody((await storedScripts(page, main)).find(item => item.id === ids[panel]), 'scripts@1.0.0', panel, ids[panel]!, true);

  // Helper rewrites a character script ID that a global script now uses when the character loads again.
  await page.evaluate(conflict => {
    const helper = Reflect.get(window, 'TavernHelper');
    helper.replaceScriptTrees([...helper.getScriptTrees({ type: 'global' }), conflict], { type: 'global' });
  }, nativeScript(ids[mixedScript]!, 'Imported global', { enabled: false }));
  await selectCharacter(page, other);
  await selectCharacter(page, main);
  await expect.poll(async () => (await storedScripts(page, main)).some(item => item.id === ids[mixedScript])).toBe(false);
  const rewritten = (await storedScripts(page, main)).find(item => item.name === 'Mixed helper');
  await connect(page);
  const drifted = await capture(page);
  expect(drifted.diagnostics).toContainEqual(expect.objectContaining({ code: 'installation-recovery-required' }));
  expect(drifted.scripts.find(item => item.script.id === rewritten!.id)?.managed).toBeNull();
  const recovered = await apply(page, [
    { release: 'scripts@1.0.0', entries: [{ entryId: panel, enabled: true, body: 'preserve-current' }, { entryId: tracker, enabled: true, body: 'preserve-current' }] },
    { release: 'mixed@1.0.0', entries: [worldbook, regex, mixedScript].map(entryId => ({ entryId, enabled: true, body: 'restore-signed' as const })) },
  ]);
  expectApplied(recovered);
  const afterRecovery = await storedScripts(page, main);
  expect(afterRecovery.find(item => item.id === rewritten!.id)).toEqual(rewritten);
  const recoveredId = recovered.snapshot!.scripts.find(item => item.managed?.entryId === mixedScript)!.script.id;
  expect([ids[mixedScript], rewritten!.id]).not.toContain(recoveredId);
  expectSignedBody(afterRecovery.find(item => item.id === recoveredId), 'mixed@1.0.0', mixedScript, recoveredId, true);

  // Uninstall removes only Ledger-owned scripts; unrelated scripts, the folder and the rewritten copy stay.
  const removed = await apply(page, []);
  expectApplied(removed);
  const afterRemoval = await storedScripts(page, main);
  expect(afterRemoval.map(item => item.id)).toEqual([unrelatedId, folder.id, rewritten!.id]);
  expect(afterRemoval[1]).toEqual(folder);
  await expect.poll(() => running(page)).toEqual([foldedId, realmId, unrelatedId, rewritten!.id].sort());

  // A character whose scripts the user declined: installed and enabled, but Helper does not run it.
  await selectCharacter(page, switchedOff);
  await answerHelperScriptConsent(page, { avatar: switchedOff, name: switchedOffName }, 'cancel');
  await connect(page);
  const off = await capture(page);
  expect(off.environment.scriptExecution).toEqual({ characterEnabled: false });
  // A target names the release's whole inventory, as the Previewer does.
  const offInstalled = await apply(page, [{ release: 'scripts@1.0.0', entries: [{ entryId: panel, enabled: true, body: 'restore-signed' }, { entryId: tracker, enabled: false, body: 'restore-signed' }] }]);
  expectApplied(offInstalled);
  const offId = offInstalled.snapshot!.scripts.find(item => item.managed?.entryId === panel)!.script.id;
  expectSignedBody((await storedScripts(page, switchedOff)).find(item => item.id === offId), 'scripts@1.0.0', panel, offId, true);
  await page.waitForTimeout(2000);
  expect(await running(page)).not.toContain(offId);

  const evidencePath = info.outputPath('native-script-install.json');
  await writeFile(evidencePath, JSON.stringify({ main, ids, installed, switched, restored, drifted, recovered, removed, offInstalled, starts: await starts(page) }, null, 2));
  await info.attach('native-script-install.json', { path: evidencePath, contentType: 'application/json' });
  await page.reload();
  expect((await storedScripts(page, main)).map(item => item.id)).toEqual([unrelatedId, folder.id, rewritten!.id]);
});

/** The card's stored extensions, read independently of the page. */
async function storedExtensions(page: Page, avatar: string) {
  return object.parse(object.parse(object.parse(await post(page, '/api/characters/get', { avatar_url: avatar })).data).extensions);
}
const storedRegexes = async (page: Page, avatar: string) => z.array(object).parse((await storedExtensions(page, avatar)).regex_scripts ?? []);

test('a script switch stored after its write deadline is reported, then loaded into Helper by the next apply', async ({ page }) => {
  test.setTimeout(300_000);
  expect(await (await page.request.get(`${fixture.url}/opening-e2e/identity.json`)).json()).toEqual({ kind: fixture.kind, instanceId: fixture.instanceId });
  // An existing character script makes Helper ask for consent on selection;
  // without it Helper never runs the installed script.
  const notes = nativeScript('5f0b3c1d-2e4a-4b6c-8d0e-1f2a3b4c5d81', 'Player notes', { enabled: false, content: '' });
  const name = `Late script switch ${Date.now()}`;
  const avatar = await importCard(page, name, { scripts: [notes], variables: {} });
  await page.goto(fixture.url);
  await page.waitForFunction(avatar => {
    const context = Reflect.get(window, 'SillyTavern')?.getContext?.();
    return Reflect.get(window, 'TavernHelper') && context?.characters.some((character: { avatar: string }) => character.avatar === avatar);
  }, avatar);
  await page.evaluate(async ({ avatar, realm }) => {
    const context = Reflect.get(window, 'SillyTavern').getContext();
    const regex = await import(new URL('/scripts/extensions/regex/engine.js', location.href).href);
    regex.allowScopedScripts(context.characters.find((character: { avatar: string }) => character.avatar === avatar));
    const helper = Reflect.get(window, 'TavernHelper');
    helper.replaceScriptTrees([...helper.getScriptTrees({ type: 'global' }).filter((tree: { name: string }) => (
      tree.name !== realm.name && tree.name !== 'Imported global')), realm], { type: 'global' });
  }, { avatar, realm: nativeScript(realmId, 'Workshop realm', { content: '' }) });
  await expectHelperConsentPending(page, { avatar, name });
  await selectCharacter(page, avatar);
  await answerHelperScriptConsent(page, { avatar, name }, 'confirm');
  await connect(page);
  const { worldbook, regex, mixedScript } = input.entryIds;
  const target = (scriptEnabled: boolean): ScriptInstallTarget => [{
    release: 'mixed@1.0.0',
    entries: [worldbook, regex, mixedScript].map(entryId => ({
      entryId, enabled: entryId !== mixedScript || scriptEnabled, body: 'restore-signed' as const,
    })),
  }];
  const installed = await apply(page, target(true));
  expectApplied(installed);
  const id = installed.snapshot!.scripts.find(item => item.managed?.entryId === mixedScript)!.script.id;
  await expect.poll(() => running(page)).toContain(id);
  // The script's startup save lands before the switch.
  await expect.poll(async () => (await storedScripts(page, avatar)).find(item => item.id === id)?.data)
    .toMatchObject({ startup: { release: '1.0.0' } });

  // The switch's script write reaches the server only after its 60-second
  // deadline; the late write stores and loads the card, then the deadline
  // guard refuses Helper activation.
  let releaseWrite!: () => void;
  const heldWrite = new Promise<void>(resolve => { releaseWrite = resolve; });
  let writeReached!: () => void;
  const reached = new Promise<void>(resolve => { writeReached = resolve; });
  let scriptWrites = 0;
  await page.route('**/api/characters/merge-attributes', async route => {
    const body = object.parse(route.request().postDataJSON());
    if (object.parse(object.parse(body.data).extensions).tavern_helper !== undefined) {
      scriptWrites += 1;
      if (scriptWrites === 1) {
        writeReached();
        await heldWrite;
      }
    }
    await route.continue();
  });
  // The harness returns once the controller's queue settles, after the late write.
  const switching = apply(page, target(false));
  await reached;
  // The write's deadline started just before this request.
  await page.waitForTimeout(61_000);
  releaseWrite();
  const switched = await switching;
  expect(switched.terminal, JSON.stringify(switched.terminal)).toMatchObject({ type: 'failure', code: 'partial-apply', partial: true });
  const stale = await capture(page);
  expect(stale.diagnostics).toContainEqual({ code: 'script-activation-unconfirmed' });
  expect(stale.scripts.find(item => item.script.id === id)?.script.enabled).toBe(false);
  expect((await storedScripts(page, avatar)).find(item => item.id === id)).toMatchObject({ enabled: false });
  expect(await running(page)).toContain(id);

  // The same target changes nothing; Helper loads the stored collection without another script write.
  const recovered = await apply(page, target(false));
  expectApplied(recovered);
  expect(scriptWrites).toBe(1);
  await expect.poll(() => running(page)).not.toContain(id);
  expect((await capture(page)).diagnostics).not.toContainEqual({ code: 'script-activation-unconfirmed' });
  await page.unroute('**/api/characters/merge-attributes');
  // A native character save posts the form's card JSON as the whole card; it keeps the switch.
  await settled(page);
  const formSaved = page.waitForResponse(response => (
    response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/characters/edit'
  ));
  await page.evaluate(() => { (Reflect.get(window, '$') as (selector: string) => { trigger(event: string): void })('#create_button').trigger('click'); });
  expect((await formSaved).ok()).toBe(true);
  expect((await storedScripts(page, avatar)).find(item => item.id === id)).toMatchObject({ enabled: false });
  await page.reload();
  expect((await storedScripts(page, avatar)).find(item => item.id === id)).toMatchObject({ enabled: false });
});

test('a Helper save held across a mixed apply cannot undo a reported success', async ({ page }) => {
  test.setTimeout(300_000);
  expect(await (await page.request.get(`${fixture.url}/opening-e2e/identity.json`)).json()).toEqual({ kind: fixture.kind, instanceId: fixture.instanceId });
  const { worldbook, regex, mixedScript } = input.entryIds;
  const notesId = '5f0b3c1d-2e4a-4b6c-8d0e-1f2a3b4c5d71';
  const notes = nativeScript(notesId, 'Player notes', { enabled: false, content: '', data: { mood: 'calm' } });
  const name = `Helper save order ${Date.now()}`;
  const avatar = await importCard(page, name, { scripts: [notes], variables: {} });
  await page.goto(fixture.url);
  await page.waitForFunction(avatar => {
    const context = Reflect.get(window, 'SillyTavern')?.getContext?.();
    return Reflect.get(window, 'TavernHelper') && context?.characters.some((character: { avatar: string }) => character.avatar === avatar);
  }, avatar);
  await page.evaluate(async ({ avatar, realm }) => {
    const context = Reflect.get(window, 'SillyTavern').getContext();
    const regex = await import(new URL('/scripts/extensions/regex/engine.js', location.href).href);
    regex.allowScopedScripts(context.characters.find((character: { avatar: string }) => character.avatar === avatar));
    const helper = Reflect.get(window, 'TavernHelper');
    helper.replaceScriptTrees([...helper.getScriptTrees({ type: 'global' }).filter((tree: { name: string }) => (
      tree.name !== realm.name && tree.name !== 'Imported global')), realm], { type: 'global' });
  }, { avatar, realm: nativeScript(realmId, 'Workshop realm', { content: '' }) });
  await expectHelperConsentPending(page, { avatar, name });
  await selectCharacter(page, avatar);
  await answerHelperScriptConsent(page, { avatar, name }, 'confirm');
  await connect(page);
  await settled(page);
  const regexesBefore = await storedRegexes(page, avatar);
  const target: ScriptInstallTarget = [{
    release: 'mixed@1.0.0',
    entries: [worldbook, regex, mixedScript].map(entryId => ({ entryId, enabled: true, body: 'restore-signed' as const })),
  }];

  // Helper's next character save leaves the page but does not reach the server yet.
  let releaseSave!: () => void;
  const heldSave = new Promise<void>(resolve => { releaseSave = resolve; });
  let saves = 0;
  await page.route('**/api/characters/edit', async route => {
    if (saves++ === 0) await heldSave;
    await route.continue();
  });
  const helperSave = page.waitForRequest('**/api/characters/edit');
  await page.evaluate(id => {
    Reflect.get(window, 'TavernHelper').updateScriptTreesWith((trees: { id: string; data: unknown }[]) => (
      trees.map(tree => tree.id === id ? { ...tree, data: { mood: 'cheerful' } } : tree)), { type: 'character' });
  }, notesId);
  await helperSave;

  // Held request: Workshop must not report a result the save can still undo.
  const refused = await page.evaluate(target => (window as unknown as TestWindow).__scriptInstallHarness.apply(target), target);
  expect(refused.terminal, JSON.stringify(refused.terminal)).toMatchObject({ type: 'failure', code: 'stale', partial: false });
  const delivered = page.waitForResponse('**/api/characters/edit');
  releaseSave();
  expect((await delivered).ok()).toBe(true);
  await page.unroute('**/api/characters/edit');
  // What the refusal reported is what storage holds: Helper's value and no Workshop write.
  expect(await storedRegexes(page, avatar)).toEqual(regexesBefore);
  expect(await storedScripts(page, avatar)).toEqual([{ ...notes, data: { mood: 'cheerful' } }]);

  // Settled request: the same apply succeeds and keeps Helper's value.
  const installed = await apply(page, target);
  expectApplied(installed);
  const regexId = installed.snapshot!.regexes.find(item => item.managed?.entryId === regex)!.regex.id;
  const scriptId = installed.snapshot!.scripts.find(item => item.managed?.entryId === mixedScript)!.script.id;
  await settled(page);
  const expectBothEnabled = async () => {
    expect((await storedRegexes(page, avatar)).find(item => item.id === regexId)).toMatchObject({ disabled: false });
    const scripts = await storedScripts(page, avatar);
    expect(scripts.find(item => item.id === scriptId)).toMatchObject({ enabled: true });
    expect(scripts.find(item => item.id === notesId)).toMatchObject({ data: { mood: 'cheerful' } });
  };
  await expectBothEnabled();
  await page.reload();
  await expectBothEnabled();
});
