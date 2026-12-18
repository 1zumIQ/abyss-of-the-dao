import { OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { test, expect, type Page } from '@playwright/test';
import { z } from 'zod';
import type { WorkshopTavernApplyPlan, WorkshopTavernObservedRegexV1, WorkshopTavernSnapshot } from '@daoyuan/domain/tavern';
import { answerHelperScriptConsentIfAsked, expectHelperConsentPending } from './helper-consent';

// The delivery process supplies files; this suite owns only its read-only input
// projection and verifies the isolated instance before issuing native writes.
const fixtureSchema = z.object({
  kind: z.literal('daoyuan-opening-isolated-tavern'),
  root: z.string(), runtime: z.string(), data: z.string(),
  url: z.string().regex(/^http:\/\/127\.0\.0\.1:\d{2,5}$/u), instanceId: z.uuid(),
});
let fixture: z.infer<typeof fixtureSchema>;
let inputs: unknown;
let javascript: string;
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repositoryRoot = path.resolve(packageRoot, '../..');
const object = z.record(z.string(), z.json());
type Harness = {
  apply(installed: boolean): Promise<{ plan: WorkshopTavernApplyPlan; snapshot: WorkshopTavernSnapshot; originalCreator: WorkshopTavernObservedRegexV1 | null; managedWorldbookName: string | null; events: unknown[] }>;
  staleCasProbe(): Promise<{ rejected: boolean }>;
};
type TestWindow = Window & { CreatorInstallHarness: { createInstallHarness(sourceWindow: () => Window, input: unknown, version: string, originalCreator?: unknown): Harness }; __creatorInstallHarness: Harness };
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

/** `originalCreator`: the unpatched built-in creator an earlier harness captured, which restoring it after a reload needs. */
async function connectNativeHarness(page: Page, version: string, originalCreator: WorkshopTavernObservedRegexV1 | null = null) {
  await page.waitForFunction(() => Array.from(document.querySelectorAll('iframe')).some(frame => {
      try { return frame.id.includes('script') && typeof Reflect.get(frame.contentWindow!, 'getCurrentCharacterId') === 'function'; } catch { return false; }
    }), undefined, { timeout: 90000 });
    await page.addScriptTag({ content: javascript });
    await page.evaluate(({ inputs, version, originalCreator }) => {
      const nativeSource = () => {
        const nativeFrame = Array.from(document.querySelectorAll('iframe')).find(frame => {
          try { return frame.id.includes('script') && typeof Reflect.get(frame.contentWindow!, 'getCurrentCharacterId') === 'function'; } catch { return false; }
        });
        if (!nativeFrame?.contentWindow) throw new Error('Native JS-Slash-Runner script realm unavailable');
        return nativeFrame.contentWindow;
      };
      const target = window as unknown as TestWindow;
      target.__creatorInstallHarness = target.CreatorInstallHarness.createInstallHarness(nativeSource, inputs, version, originalCreator);
    }, { inputs, version, originalCreator });
}

for (const version of OPENING_CORE_VERSIONS) {
  test(`${version} native reload and uninstall restore both the creator and the retained MOD body`, async ({ page }, info) => {
    expect(await (await page.request.get(`${fixture.url}/opening-e2e/identity.json`)).json()).toEqual({ kind: fixture.kind, instanceId: fixture.instanceId });
    const source = object.parse(JSON.parse(await readFile(path.join(repositoryRoot, `packages/data/data/cards/${version}/source.json`), 'utf8')));
    const data = object.parse(source.data); const extensions = object.parse(data.extensions);
    const baselineRegexes = z.array(object).parse(extensions.regex_scripts);
    const originalCreator = baselineRegexes.find(regex => regex.scriptName === '开局创造人物2');
    expect(originalCreator).toBeDefined();
    // Import a fresh native character for every run; preserve all original Regex bytes.
    // Preserve native MVU/ZOD scripts; authorize the imported card through Helper's UI.
    const helper = object.parse(extensions.tavern_helper);
    helper.scripts = z.array(object).parse(helper.scripts).map(script => ({ ...script, enabled: script.name === 'MVU' || script.name === 'ZOD' }));
    extensions.tavern_helper = helper;
    const stamp = Date.now();
    const bookName = `Creator install ${version} ${stamp}`;
    // The card keeps its official name: the host identifies the registered card, and so the
    // built-in creator's original, by the captured name. Tavern gives the import a fresh avatar.
    const name = z.string().parse(data.name);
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
    // The opening fixture pre-approves the official name, so only the run-unique avatar can still be unanswered.
    await expectHelperConsentPending(page, { avatar });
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
    // Helper 4.11+ keys consent by the fresh avatar and asks; 4.9.x keys it by the pre-approved name and does not.
    await answerHelperScriptConsentIfAsked(page, { avatar, name }, 'confirm');
    await connectNativeHarness(page, version);
    const originalReadback = object.parse(await post(page, '/api/characters/get', { avatar_url: avatar }));
    const readRegexes = (card: z.infer<typeof object>) => z.array(object).parse(object.parse(object.parse(card.data).extensions).regex_scripts);
    expect(readRegexes(originalReadback)).toEqual(baselineRegexes);
    const installed = await page.evaluate(() => (window as unknown as TestWindow).__creatorInstallHarness.apply(true));
    // The patch-only creator package owns no Regex: the built-in creator is patched in place,
    // keeping its identity and live switch, and the Ledger records it with the card's core version.
    expect(installed.snapshot.regexes.some(item => item.managed?.packageId !== undefined)).toBe(false);
    const patchedCreator = installed.snapshot.regexes.find(item => item.regex.id === originalCreator!.id);
    expect(patchedCreator?.regex).toMatchObject({ id: originalCreator!.id, scriptName: originalCreator!.scriptName, enabled: originalCreator!.disabled !== true });
    expect(patchedCreator?.regex.replaceString).not.toBe(originalCreator!.replaceString);
    expect(installed.snapshot.installation?.replacements).toEqual(expect.arrayContaining([expect.objectContaining({
      target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.开局创造人物2' }, kind: 'regex', ownerVersion: version,
    }), expect.objectContaining({ kind: 'worldbook', ownerVersion: '1.0.0' })]));
    expect(installed.originalCreator).toMatchObject({ id: originalCreator!.id, replaceString: originalCreator!.replaceString });
    await expect.poll(async () => {
      for (const frame of page.frames()) if (await frame.getByRole('link', { name: 'Reshape Your Fate, return to character and mode' }).isVisible().catch(() => false)) return true;
      return false;
    }).toBe(true);
    await page.screenshot({ path: info.outputPath('native-installed-creator.png') });
    const nativeInstalled = readRegexes(object.parse(await post(page, '/api/characters/get', { avatar_url: avatar })));
    expect(nativeInstalled.map(regex => regex.id)).toEqual(baselineRegexes.map(regex => regex.id));
    expect(nativeInstalled.find(regex => regex.id === originalCreator!.id)).toMatchObject({ scriptName: originalCreator!.scriptName, disabled: originalCreator!.disabled, replaceString: patchedCreator!.regex.replaceString });
    expect(nativeInstalled.filter(regex => regex.id !== originalCreator!.id)).toEqual(baselineRegexes.filter(regex => regex.id !== originalCreator!.id));
    const ordinary = installed.snapshot.worldbookEntries.find(item => item.managed?.packageId.endsWith('_regular'));
    expect(ordinary?.entry.content).toBe('Snow falls over DaoYuan.\n梅花开了。');
    const cas = await page.evaluate(() => (window as unknown as TestWindow).__creatorInstallHarness.staleCasProbe());
    expect(cas.rejected).toBe(true);
    expect(readRegexes(object.parse(await post(page, '/api/characters/get', { avatar_url: avatar })))).toEqual(nativeInstalled);
    await page.reload();
    await page.waitForFunction(avatar => Reflect.get(window, 'SillyTavern')?.getContext?.().characters.some((character: { avatar: string }) => character.avatar === avatar) && Reflect.get(window, 'TavernHelper'), avatar);
    await page.evaluate(async avatar => {
      const context = Reflect.get(window, 'SillyTavern').getContext();
      await context.selectCharacterById(context.characters.findIndex((character: { avatar: string }) => character.avatar === avatar));
    }, avatar);
    const readBook = async () => object.parse(await post(page, '/api/worldinfo/get', { name: installed.managedWorldbookName }));
    const bookBodies = (book: z.infer<typeof object>) => Object.values(z.record(z.string(), object).parse(book.entries)).map(entry => entry.content);
    expect(bookBodies(await readBook())).toContain(ordinary!.entry.content);
    await connectNativeHarness(page, version, installed.originalCreator);
    const restored = await page.evaluate(() => (window as unknown as TestWindow).__creatorInstallHarness.apply(false));
    expect(restored.snapshot.installation?.replacements ?? []).toEqual([]);
    expect(restored.snapshot.worldbookEntries.find(item => item.managed?.packageId.endsWith('_regular'))?.entry).toEqual({ ...ordinary?.entry, content: 'Snow falls over DaoYuan.' });
    expect(readRegexes(object.parse(await post(page, '/api/characters/get', { avatar_url: avatar })))).toEqual(baselineRegexes);
    const durableBook = await readBook();
    const bodies = bookBodies(durableBook);
    expect(bodies).toContain('Snow falls over DaoYuan.');
    expect(bodies).not.toContain(ordinary!.entry.content);
    const evidencePath = info.outputPath('native-install-restore.json');
    await writeFile(evidencePath, JSON.stringify({ avatar, installed, cas, restored, durableBook }, null, 2));
    await info.attach('native-install-restore.json', { path: evidencePath, contentType: 'application/json' });
    await page.reload();
    expect(readRegexes(object.parse(await post(page, '/api/characters/get', { avatar_url: avatar })))).toEqual(baselineRegexes);
  });
}
