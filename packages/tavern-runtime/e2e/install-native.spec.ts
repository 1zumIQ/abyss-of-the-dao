import { OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { test, expect, type Page } from '@playwright/test';
import { z } from 'zod';
import type { WorkshopTavernApplyPlanV1, WorkshopTavernSnapshotV2 } from '@daoyuan/domain/tavern';

// The delivery process supplies files; this suite owns only its read-only input
// projection and verifies the isolated instance before issuing native writes.
const fixtureSchema = z.object({
  kind: z.literal('daoyuan-opening-isolated-tavern'),
  root: z.string(), runtime: z.string(), data: z.string(),
  url: z.literal('http://127.0.0.1:18765'), instanceId: z.uuid(),
});
let fixture: z.infer<typeof fixtureSchema>;
let inputs: unknown;
let javascript: string;
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repositoryRoot = path.resolve(packageRoot, '../..');
const object = z.record(z.string(), z.json());
type Harness = {
  apply(installed: boolean): Promise<{ plan: WorkshopTavernApplyPlanV1; snapshot: WorkshopTavernSnapshotV2; managedWorldbookName: string | null; events: unknown[] }>;
  staleCasProbe(): Promise<{ rejected: boolean }>;
};
type TestWindow = Window & { CreatorInstallHarness: { createInstallHarness(sourceWindow: () => Window, input: unknown, version: string): Harness }; __creatorInstallHarness: Harness };
test.beforeAll(async () => {
  const manifestPath = process.env.OPENING_TAVERN_FIXTURE;
  const inputsPath = process.env.CREATOR_INSTALL_FIXTURE;
  if (!manifestPath || !inputsPath) throw new Error('Set OPENING_TAVERN_FIXTURE and CREATOR_INSTALL_FIXTURE to local fixture JSON paths.');
  fixture = fixtureSchema.parse(JSON.parse(await readFile(manifestPath, 'utf8')));
  const fixtureRoot = await realpath(fixture.root);
  if (!path.basename(fixtureRoot).startsWith('daoyuan-opening-tavern-')
    || path.resolve(fixture.runtime) !== path.join(fixture.root, 'runtime')
    || path.resolve(fixture.data) !== path.join(fixture.root, 'data')) {
    throw new Error('Expected an isolated opening fixture.');
  }
  inputs = JSON.parse(await readFile(inputsPath, 'utf8'));
  const bundle = await build({ absWorkingDir: packageRoot, entryPoints: [path.join(packageRoot, 'src/entrypoint/__fixtures__/install-native.ts')], bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'CreatorInstallHarness', target: 'es2022' });
  javascript = bundle.outputFiles[0]!.text;
});

async function post(page: Page, endpoint: string, body: unknown) {
  const token = z.object({ token: z.string() }).parse(await (await page.request.get(`${fixture.url}/csrf-token`)).json()).token;
  const response = await page.request.post(`${fixture.url}${endpoint}`, { headers: { 'X-CSRF-Token': token }, data: body });
  expect(response.ok(), `${endpoint}: ${response.status()}`).toBe(true);
  return response.json() as Promise<unknown>;
}

async function connectNativeHarness(page: Page, version: string) {
  await page.waitForFunction(() => Array.from(document.querySelectorAll('iframe')).some(frame => {
      try { return frame.id.includes('script') && typeof Reflect.get(frame.contentWindow!, 'getCurrentCharacterId') === 'function'; } catch { return false; }
    }), undefined, { timeout: 90000 });
    await page.addScriptTag({ content: javascript });
    await page.evaluate(({ inputs, version }) => {
      const nativeSource = () => {
        const nativeFrame = Array.from(document.querySelectorAll('iframe')).find(frame => {
          try { return frame.id.includes('script') && typeof Reflect.get(frame.contentWindow!, 'getCurrentCharacterId') === 'function'; } catch { return false; }
        });
        if (!nativeFrame?.contentWindow) throw new Error('Native JS-Slash-Runner script realm unavailable');
        return nativeFrame.contentWindow;
      };
      const target = window as unknown as TestWindow;
      target.__creatorInstallHarness = target.CreatorInstallHarness.createInstallHarness(nativeSource, inputs, version);
    }, { inputs, version });
}

for (const version of OPENING_CORE_VERSIONS) {
  test(`${version} native install and original creator restore preserve ordinary MOD`, async ({ page }, info) => {
    expect(await (await page.request.get(`${fixture.url}/opening-e2e/identity.json`)).json()).toEqual({ kind: fixture.kind, instanceId: fixture.instanceId });
    const source = object.parse(JSON.parse(await readFile(path.join(repositoryRoot, `packages/data/data/cards/${version}/source.json`), 'utf8')));
    const data = object.parse(source.data); const extensions = object.parse(data.extensions);
    const baselineRegexes = z.array(object).parse(extensions.regex_scripts);
    const originalCreator = baselineRegexes.find(regex => regex.scriptName === '开局创造人物2');
    expect(originalCreator).toBeDefined();
    // Import a fresh native character for every run; preserve all original Regex bytes.
    // Preserve native MVU/ZOD scripts; authorize the imported avatar through Helper's UI.
    const helper = object.parse(extensions.tavern_helper);
    helper.scripts = z.array(object).parse(helper.scripts).map(script => ({ ...script, enabled: script.name === 'MVU' || script.name === 'ZOD' }));
    extensions.tavern_helper = helper;
    const bookName = `Creator install ${version} ${Date.now()}`;
    extensions.world = bookName; data.extensions = extensions;
    data.first_mes = '[重塑仙缘]'; source.first_mes = '[重塑仙缘]'; source.data = data;
    const token = z.object({ token: z.string() }).parse(await (await page.request.get(`${fixture.url}/csrf-token`)).json()).token;
    const imported = await page.request.post(`${fixture.url}/api/characters/import`, { headers: { 'X-CSRF-Token': token }, multipart: { file_type: 'json', avatar: { name: 'creator-install.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(source)) } } });
    expect(imported.ok()).toBe(true);
    const importedName = z.object({ file_name: z.string() }).parse(await imported.json()).file_name;
    const avatar = importedName.endsWith('.png') ? importedName : `${importedName}.png`;
    await page.goto(fixture.url);
    await page.waitForFunction(avatar => {
      const context = Reflect.get(window, 'SillyTavern')?.getContext?.();
      return context?.characters.some((character: { avatar: string }) => character.avatar === avatar) && Reflect.get(window, 'TavernHelper');
    }, avatar);
    await page.evaluate(async ({ avatar, bookName }) => {
      const context = Reflect.get(window, 'SillyTavern').getContext();
      const index = context.characters.findIndex((character: { avatar: string }) => character.avatar === avatar);
      const character = context.characters[index];
      const world: { convertCharacterBook(input: unknown): unknown; saveWorldInfo(name: string, body: unknown, immediate: boolean): Promise<void>; updateWorldInfoList(): Promise<void> } = await import(new URL('/scripts/world-info.js', location.href).href);
      await world.saveWorldInfo(bookName, world.convertCharacterBook(character.data.character_book), true);
      await world.updateWorldInfoList();
      const regex: { allowScopedScripts(character: unknown): void } = await import(new URL('/scripts/extensions/regex/engine.js', location.href).href);
      regex.allowScopedScripts(character);
      await context.selectCharacterById(index);
    }, { avatar, bookName });
    const scriptPermission = page.getByRole('heading', {
      name: /^角色卡 '.+' 中包含酒馆助手可用的嵌入式脚本$/u,
    });
    await expect(scriptPermission).toBeVisible();
    // Helper versions identify the same imported card by its official name or avatar.
    expect([avatar, z.string().parse(data.name)].map(identity => `角色卡 '${identity}' 中包含酒馆助手可用的嵌入式脚本`))
      .toContain(await scriptPermission.textContent());
    await page.getByRole('dialog').filter({ has: scriptPermission }).getByRole('button', { name: '确认', exact: true }).click();
    await expect(scriptPermission).not.toBeVisible();
    await connectNativeHarness(page, version);
    const originalReadback = object.parse(await post(page, '/api/characters/get', { avatar_url: avatar }));
    const readRegexes = (card: z.infer<typeof object>) => z.array(object).parse(object.parse(object.parse(card.data).extensions).regex_scripts);
    expect(readRegexes(originalReadback)).toEqual(baselineRegexes);
    const installed = await page.evaluate(() => (window as unknown as TestWindow).__creatorInstallHarness.apply(true));
    const compiled = installed.snapshot.regexes.find(item => item.managed?.packageId.endsWith('_creator'));
    expect(compiled?.regex.enabled).toBe(true);
    expect(compiled?.regex.replaceString).toContain('daoyuan-character-creator');
    await expect.poll(async () => {
      for (const frame of page.frames()) if (await frame.getByRole('link', { name: 'Reshape Your Fate, return to character and mode' }).isVisible().catch(() => false)) return true;
      return false;
    }).toBe(true);
    await page.screenshot({ path: info.outputPath('native-installed-creator.png') });
    const nativeInstalled = readRegexes(object.parse(await post(page, '/api/characters/get', { avatar_url: avatar })));
    expect(nativeInstalled.find(regex => regex.id === originalCreator!.id)).toEqual({ ...originalCreator, disabled: true });
    expect(nativeInstalled.filter(regex => regex.id !== originalCreator!.id && regex.id !== compiled!.regex.id)).toEqual(baselineRegexes.filter(regex => regex.id !== originalCreator!.id));
    const ordinary = installed.snapshot.worldbookEntries.find(item => item.managed?.packageId.endsWith('_regular'));
    expect(ordinary?.entry.content).toBe('Snow falls over DaoYuan.');
    const cas = await page.evaluate(() => (window as unknown as TestWindow).__creatorInstallHarness.staleCasProbe());
    expect(cas.rejected).toBe(true);
    expect(readRegexes(object.parse(await post(page, '/api/characters/get', { avatar_url: avatar })))).toEqual(nativeInstalled);
    await page.reload();
    await page.waitForFunction(avatar => Reflect.get(window, 'SillyTavern')?.getContext?.().characters.some((character: { avatar: string }) => character.avatar === avatar) && Reflect.get(window, 'TavernHelper'), avatar);
    await page.evaluate(async avatar => {
      const context = Reflect.get(window, 'SillyTavern').getContext();
      await context.selectCharacterById(context.characters.findIndex((character: { avatar: string }) => character.avatar === avatar));
    }, avatar);
    await connectNativeHarness(page, version);
    const restored = await page.evaluate(() => (window as unknown as TestWindow).__creatorInstallHarness.apply(false));
    expect(restored.snapshot.regexes.some(item => item.managed?.packageId.endsWith('_creator'))).toBe(false);
    expect(restored.snapshot.worldbookEntries.find(item => item.managed?.packageId.endsWith('_regular'))?.entry).toEqual(ordinary?.entry);
    expect(readRegexes(object.parse(await post(page, '/api/characters/get', { avatar_url: avatar })))).toEqual(baselineRegexes);
    const managedName = restored.managedWorldbookName;
    expect(managedName).toBeDefined();
    const durableBook = object.parse(await post(page, '/api/worldinfo/get', { name: managedName }));
    expect(Object.values(z.record(z.string(), object).parse(durableBook.entries)).some(entry => entry.content === 'Snow falls over DaoYuan.')).toBe(true);
    const evidencePath = info.outputPath('native-install-restore.json');
    await writeFile(evidencePath, JSON.stringify({ avatar, installed, cas, restored, durableBook }, null, 2));
    await info.attach('native-install-restore.json', { path: evidencePath, contentType: 'application/json' });
    await page.reload();
    expect(readRegexes(object.parse(await post(page, '/api/characters/get', { avatar_url: avatar })))).toEqual(baselineRegexes);
  });
}
