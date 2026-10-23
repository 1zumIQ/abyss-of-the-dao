// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import { readTavernWorkload } from './host-workload';

function host(context: Record<string, unknown>): Window {
  return { SillyTavern: { getContext: () => context } } as unknown as Window;
}

const script = (id: string, enabled: boolean, content: string) => ({
  type: 'script', id, name: id, enabled, content,
});

describe('Tavern workload diagnostics', () => {
  it('summarizes every current source without copying code or variables', () => {
    const privateSource = 'private script source';
    const readPresetExtensionField = vi.fn(({ path }: { path: string }) => (
      path === 'regex_scripts'
        ? [{ id: 'preset-regex', scriptName: 'preset regex', findRegex: 'a', replaceString: 'b', disabled: true }]
        : [script('preset-script', true, privateSource)]
    ));
    const result = readTavernWorkload(host({
      characterId: 0,
      chat: [{ mes: 'private message' }],
      characters: [{ avatar: 'character.png', data: { extensions: {
        regex_scripts: [{ id: 'character-regex', findRegex: 'ab', replaceString: 'cd' }],
        tavern_helper: [['scripts', [{ type: 'folder', enabled: false, scripts: [
          script('disabled-folder-script', true, privateSource),
        ] }, script('character-script', true, privateSource)]]],
      } } }],
      extensionSettings: {
        disabledExtensions: [], character_allowed_regex: ['character.png'],
        preset_allowed_regex: { openai: ['preset'] },
        regex: [{ id: 'global-regex', findRegex: 'a', replaceString: '' }],
        tavern_helper: { script: {
          enabled: { global: true, characters: ['character.png'], presets: [] },
          scripts: [script('global-script', true, privateSource)],
        } },
      },
      getPresetManager: () => ({ apiId: 'openai', getSelectedPresetName: () => 'preset', readPresetExtensionField }),
    }));
    expect(result).toMatchObject({
      source: 'host-memory', chatMessageCount: 1,
      regex: {
        global: { count: 1, configuredEnabledCount: 1, scopeEnabled: true, contentChars: 1 },
        character: { count: 1, configuredEnabledCount: 1, scopeEnabled: true, contentChars: 4 },
        preset: { count: 1, configuredEnabledCount: 0, scopeEnabled: true, contentChars: 2 },
      },
      scripts: {
        global: { count: 1, configuredEnabledCount: 1, scopeEnabled: true },
        character: { count: 2, configuredEnabledCount: 1, folderCount: 1, scopeEnabled: true },
        preset: { count: 1, configuredEnabledCount: 1, scopeEnabled: false },
      },
    });
    expect(readPresetExtensionField.mock.calls).toEqual([
      [{ path: 'regex_scripts' }], [{ path: 'tavern_helper.scripts' }],
    ]);
    expect(JSON.stringify(result)).not.toContain(privateSource);
    expect(JSON.stringify(result)).not.toContain('private message');
  });

  it('retains exact totals with at most five bounded identities even for a large library', () => {
    const scripts = Array.from({ length: 1000 }, (_, index) => ({
      ...script(String(index), index % 2 === 0, 'x'.repeat(index)),
      name: 'n'.repeat(1000), data: { large: 'private variables'.repeat(100) },
    }));
    const result = readTavernWorkload(host({ extensionSettings: { tavern_helper: { script: { scripts } } } }));
    expect(result?.scripts.global).toMatchObject({
      count: 1000, configuredEnabledCount: 500, contentChars: 499500, omittedItems: 995,
      scopeEnabled: null,
      largest: [999, 998, 997, 996, 995].map((index) => ({
        id: String(index), contentChars: index, name: 'n'.repeat(120),
      })),
    });
    expect(JSON.stringify(result).length).toBeLessThan(2000);
    expect(JSON.stringify(result)).not.toContain('private variables');
  });

  it('distinguishes unavailable or invalid host sources from a known empty collection', () => {
    const context = {
      characterId: 0,
      characters: [{ avatar: 'character.png', data: { extensions: { tavern_helper: 42 } } }],
      extensionSettings: { regex: [], tavern_helper: { script: { scripts: [] } } },
      getPresetManager: () => { throw new Error('preset unavailable'); },
    };
    const result = readTavernWorkload(host(context));
    expect(result?.regex.global?.count).toBe(0);
    expect(result?.scripts.global?.count).toBe(0);
    expect(result?.scripts.character).toBeNull();
    expect(result?.scripts.preset).toBeNull();
    expect(readTavernWorkload(host({ extensionSettings: { tavern_helper: {} } }))?.scripts.global?.count).toBe(0);
    expect(readTavernWorkload(host({}))).toMatchObject({
      regex: { global: null, character: null, preset: null },
      scripts: { global: null, character: null, preset: null },
    });
    expect(readTavernWorkload({} as Window)).toBeNull();
  });
});
