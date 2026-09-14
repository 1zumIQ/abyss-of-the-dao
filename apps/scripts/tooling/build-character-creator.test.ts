// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { JSDOM, VirtualConsole } from 'jsdom';
import { fireEvent, within } from '@testing-library/react';
import { createRequire } from 'node:module';
import { WORKSHOP_DYMOD_LIMITS } from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';
import {
  buildCharacterCreator, characterCreatorRegexSchema, createCharacterCreatorHtml, createOpeningDataModule,
  CHARACTER_CREATOR_REGEX_ID, type CharacterCreatorBuildResult,
} from './build-character-creator';

const require = createRequire(import.meta.url);

function prepareBrowser(window: JSDOM['window']) {
  Object.defineProperty(window, 'TextDecoder', { value: TextDecoder });
  Object.defineProperty(window, 'TextEncoder', { value: TextEncoder });
  Object.defineProperty(window, 'structuredClone', { value: structuredClone });
  window.HTMLElement.prototype.scrollIntoView = () => undefined;
  window.scrollTo = () => undefined;
}

describe('self-contained character creator Regex build', () => {
  let outputDirectory: string;
  let artifact: CharacterCreatorBuildResult;
  beforeAll(async () => {
    outputDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'daoyuan-opening-build-'));
    artifact = await buildCharacterCreator({ workshopOrigin: 'http://127.0.0.1:3000', outputDirectory });
  });
  afterAll(async () => { await fs.rm(outputDirectory, { recursive: true, force: true }); });

  it('writes an independent native Regex with the original entry semantics and no extra Markdown fence', async () => {
    const input: unknown = JSON.parse(await fs.readFile(artifact.regexPath, 'utf8'));
    const regex = characterCreatorRegexSchema.parse(input);
    expect(regex.id).toBe(CHARACTER_CREATOR_REGEX_ID);
    expect(regex.id).not.toBe('525b64bd-cb0c-4bc4-886d-fdd8d0a1c428');
    expect(regex).toMatchObject({ findRegex: '\\[重塑仙缘\\]', placement: [2], markdownOnly: true, promptOnly: false, runOnEdit: true, substituteRegex: 0 });
    expect(regex.replaceString.match(/```/gu)).toHaveLength(2);
    expect(regex.replaceString).not.toMatch(/\{\{|\$(?:\d+|<)/u);
    expect(regex.replaceString).not.toContain('<script src=');
    expect(Buffer.byteLength(JSON.stringify(regex))).toBeLessThanOrEqual(WORKSHOP_DYMOD_LIMITS.entryDocumentBytes);
    const notes = await fs.readFile(artifact.guidancePath, 'utf8');
    expect(notes).toContain('5.2.0 || 5.3.0');
    expect(notes).toContain('daoyuan.character_creator');
    expect(notes).toContain('尚未发布、签名');
  });

  // Real bundle execution and JSDOM accessibility queries share CPUs with other workspaces.
  it('actually executes the IIFE and mounts the same Vue SFC in its local debug document', async () => {
    const errors: Error[] = [];
    const virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', (error) => { errors.push(error); });
    const dom = new JSDOM(await fs.readFile(artifact.debugHtmlPath!, 'utf8'), {
      url: pathToFileURL(artifact.debugHtmlPath!).href,
      runScripts: 'dangerously', resources: 'usable', virtualConsole, beforeParse: prepareBrowser,
    });
    try {
      // The debug document loads its copied Vue runtime before executing the IIFE.
      await new Promise<void>((resolve) => {
        dom.window.addEventListener('load', () => resolve(), { once: true });
      });
      const view = within(dom.window.document.body);
      expect(view.getByRole('textbox', { name: /姓名/u })).toHaveProperty('value', '林青');
      const global: unknown = Reflect.get(dom.window, 'DaoYuanCharacterCreator');
      expect(global).toEqual(expect.objectContaining({ mountCharacterCreator: expect.any(Function), bootstrapCharacterCreator: expect.any(Function) }));
      expect(view.getByText(/本地演示 · 示例预设只用于界面检查/u)).toBeTruthy();
      const navigation = within(view.getByRole('navigation', { name: '开局创建步骤' }));
      fireEvent.click(navigation.getByRole('button', { name: /开局总览/u }));
      await vi.waitFor(() => expect(view.getByRole('button', { name: /开始游戏/u })).toHaveProperty('disabled', true));
      fireEvent.click(view.getByRole('button', { name: '工坊预设' }));
      await vi.waitFor(() => expect(view.getByRole('heading', { name: '青丘来客' })).toBeTruthy());
      expect(view.getByText(/共 3 份/u)).toBeTruthy();
      expect(errors).toEqual([]);
    } finally { dom.window.dispatchEvent(new dom.window.Event('pagehide')); dom.window.close(); }
  }, 15_000);

  it('preserves literal end tags, Unicode, Tavern macros and replacement groups inside inline code', () => {
    const payload = '</script>```{{user}}$1$<name>青丘';
    const html = createCharacterCreatorHtml(`globalThis.literal=${JSON.stringify(payload)};`, 'body::before{content:"</style><script>not executed</script>"}', 'globalThis.booted=true;');
    const dom = new JSDOM(html, {
      runScripts: 'dangerously', beforeParse(window) {
        prepareBrowser(window);
        Object.defineProperty(window, 'Vue', { value: { version: '3.5.42', createApp() {}, shallowRef() {} } });
        Object.defineProperty(window, 'z', { value: { object() {}, uuidv4() {} } });
      },
    });
    try {
      const literal: unknown = Reflect.get(dom.window, 'literal');
      const booted: unknown = Reflect.get(dom.window, 'booted');
      expect(literal).toBe(payload); expect(booted).toBe(true);
      expect(dom.window.document.head.querySelector('style:last-child')?.textContent).toContain('</style><script>not executed</script>');
      expect(html).not.toContain(payload);
    } finally { dom.window.close(); }
  });

  it('shows an actionable message before loading the implementation when host Vue is absent', () => {
    const dom = new JSDOM(createCharacterCreatorHtml('throw new Error("must not execute")', 'body{}', ''), { runScripts: 'dangerously' });
    try { expect(dom.window.document.getElementById('daoyuan-character-creator')?.textContent).toContain('请更新酒馆助手'); }
    finally { dom.window.close(); }
  });

  it('shows an actionable message before loading the implementation when host zod is absent', () => {
    const dom = new JSDOM(createCharacterCreatorHtml('throw new Error("must not execute")', 'body{}', ''), {
      runScripts: 'dangerously',
      beforeParse(window) {
        Object.defineProperty(window, 'Vue', { value: { version: '3.5.42', createApp() {}, shallowRef() {} } });
      },
    });
    try { expect(dom.window.document.getElementById('daoyuan-character-creator')?.textContent).toContain('zod'); }
    finally { dom.window.close(); }
  });

  it('round-trips every core version through the shared-pool opening data module', async () => {
    const entryPath = require.resolve('@daoyuan/catalog-data/opening');
    const raw: unknown = JSON.parse(await fs.readFile(path.join(path.dirname(entryPath), 'builtin-data.json'), 'utf8'));
    const source = createOpeningDataModule(raw as Record<string, unknown>);
    // Evaluate the generated ESM body without a bundler: declarations plus a returned default export.
    const snapshot = new Function(`${source.replace('export default', 'return')}`)() as unknown;
    expect(snapshot).toEqual(raw);
  });

  it('shrinks near-identical version pools into one full pool plus key overrides', () => {
    const shared = { a: [1, 2], b: 'x', c: { deep: true } };
    const source = createOpeningDataModule({
      v1: shared, v2: shared,
      v3: { a: [1, 3], b: 'x', c: { deep: true } },
    });
    expect(source).toContain('const base=');
    expect(source).toContain('overrides1=');
    expect(source).not.toContain('pool1=');
    const snapshot = new Function(`${source.replace('export default', 'return')}`)() as typeof shared & { v3: typeof shared };
    expect(snapshot.v3).toEqual({ a: [1, 3], b: 'x', c: { deep: true } });
  });

  it('requires an explicit origin and refuses public materialization while the Scripts zone is disabled', async () => {
    await expect(buildCharacterCreator({ workshopOrigin: 'https://example.test/path', outputDirectory })).rejects.toThrow('explicit HTTP(S) origin');
    vi.stubEnv('DAOYUAN_SCRIPTS_ZONE_ENABLED', 'false');
    try {
      await expect(buildCharacterCreator({
        workshopOrigin: 'http://127.0.0.1:3000',
        outputDirectory: fileURLToPath(new URL('../public/scripts/character-creator', import.meta.url)),
      })).rejects.toThrow('Scripts zone is disabled');
    }
    finally { vi.unstubAllEnvs(); }
  });
});
