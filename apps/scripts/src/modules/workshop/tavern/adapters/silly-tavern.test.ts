import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
} from '../domain';
import {
  WorkshopTavernAdapterError,
  createSillyTavernWorkshopAdapter,
} from './silly-tavern';

function rawWorldbookEntry(overrides: Readonly<Record<string, unknown>> = {}) {
  return {
    uid: 0,
    name: 'Legacy lore',
    enabled: true,
    strategy: {
      type: 'selective',
      keys: [],
      keys_secondary: {
        keys: [],
        // Legal historical data can omit `logic`.
      },
      scan_depth: 'same_as_global',
    },
    position: {
      type: 'before_character_definition',
      role: 'system',
      depth: 4,
      order: 100,
    },
    content: 'private legacy body',
    probability: 100,
    recursion: {
      prevent_incoming: false,
      prevent_outgoing: false,
      delay_until: null,
    },
    effect: {
      sticky: null,
      cooldown: null,
      delay: null,
    },
    ...overrides,
  };
}

function rawRegex() {
  return {
    id: '123e4567-e89b-42d3-a456-426614174000',
    script_name: 'Environment Regex',
    enabled: true,
    find_regex: '/foo/g',
    replace_string: 'bar',
    trim_strings: [],
    source: {
      user_input: true,
      ai_output: false,
      slash_command: false,
      world_info: false,
      reasoning: false,
    },
    destination: { display: true, prompt: true },
    run_on_edit: false,
    min_depth: null,
    max_depth: null,
  };
}

function createHost(
  worldbooks: Readonly<Record<string, readonly unknown[]>>,
) {
  return {
    getCurrentCharacterId: () => 'character.png',
    getCurrentCharacterName: () => 'Character',
    getWorldbookNames: () => Object.keys(worldbooks),
    getCharWorldbookNames: () => ({
      primary: 'Current',
      additional: [],
    }),
    getWorldbook: (name: unknown) => worldbooks[String(name)],
    getTavernRegexes: () => [],
    replaceTavernRegexes: () => undefined,
    createOrReplaceWorldbook: () => undefined,
    rebindCharWorldbooks: () => undefined,
  };
}

describe('SillyTavern Workshop adapter', () => {
  it('separates global ownership scanning from strict current content projection', async () => {
    const adapter = createSillyTavernWorkshopAdapter(createHost({
      Current: [rawWorldbookEntry({ name: 'Current lore' })],
      Eldoria: [
        { name: 'Unrelated malformed legacy entry', content: 'private body' },
      ],
      'Legacy Legal': [rawWorldbookEntry()],
    }));

    await expect(adapter.scanOwnership()).resolves.toMatchObject({
      characterId: 'character.png',
      worldbookNames: ['Current', 'Eldoria', 'Legacy Legal'],
      ownershipWorldbooks: [
        { name: 'Current', controls: [] },
        { name: 'Eldoria', controls: [] },
        { name: 'Legacy Legal', controls: [] },
      ],
    });
    await expect(adapter.readWorldbook('Legacy Legal')).resolves.toMatchObject({
      entries: [{
        strategy: {
          keysSecondary: {
            logic: 'and_any',
          },
        },
      }],
    });
  });

  it('keeps malformed reserved control entries visible to ownership checks', async () => {
    const adapter = createSillyTavernWorkshopAdapter(createHost({
      Current: [],
      Managed: [rawWorldbookEntry({
        name: WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
        strategy: {
          type: 'selective',
          keys: [],
          keys_secondary: {
            logic: 'unsupported',
            keys: [],
          },
          scan_depth: 'same_as_global',
        },
        extra: {
          daoyuanWorkshop: {
            schemaVersion: 1,
            data: { private: 'must remain controller-local' },
          },
        },
      })],
    }));

    const scan = await adapter.scanOwnership();

    expect(scan.ownershipWorldbooks).toContainEqual({
      name: 'Managed',
      controls: [{ kind: 'binding', status: 'invalid' }],
    });
  });

  it('reports only safe stage and field metadata for strict projection failures', async () => {
    const adapter = createSillyTavernWorkshopAdapter(createHost({
      Current: [rawWorldbookEntry({
        name: 'Private Worldbook Name',
        content: 'secret正文',
        strategy: {
          type: 'selective',
          keys: [],
          keys_secondary: {
            logic: 'unsupported',
            keys: [],
          },
          scan_depth: 'same_as_global',
        },
      })],
    }));

    const error = await adapter.readWorldbook('Current').catch(
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(WorkshopTavernAdapterError);
    expect(error).toMatchObject({
      diagnostic: {
        stage: 'content-projection',
        field: 'worldbook-entry.strategy.keys-secondary.logic',
      },
    });
    expect((error as Error).message).toBe(
      'Workshop Tavern host data is incompatible',
    );
    expect(JSON.stringify((error as WorkshopTavernAdapterError).diagnostic))
      .not.toMatch(/secret|正文|Private Worldbook/u);
  });

  it('captures global/preset Regex and declared helper installation state', async () => {
    const regexOptions: unknown[] = [];
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      getTavernRegexes: (option: unknown) => {
        regexOptions.push(option);
        return [rawRegex()];
      },
      getCharacter: () => ({
        data: { extensions: { tavern_helper: { scripts: [] } } },
      }),
      getTavernVersion: () => '1.18.0',
      getTavernHelperVersion: () => '4.8.19',
      isInstalledExtension: () => true,
      getExtensionType: () => 'local',
      getExtensionStatus: () => ({ is_up_to_date: true }),
    });

    const globalRegexes = await adapter.readGlobalRegexes();
    const presetRegexes = await adapter.readPresetRegexes();
    const environment = await adapter.readEnvironment();

    expect(regexOptions).toEqual([
      { type: 'global' },
      { type: 'preset', name: 'in_use' },
    ]);
    expect(globalRegexes[0]).toMatchObject({
      scriptName: 'Environment Regex',
      destination: { display: true, prompt: true },
    });
    expect(presetRegexes).toHaveLength(1);
    expect(environment).toEqual({
      coverage: { runtime: true, extensions: true },
      environment: {
        runtime: {
          sillyTavernVersion: '1.18.0',
          tavernHelperVersion: '4.8.19',
        },
        extensions: [{
          id: 'JS-Slash-Runner',
          versionRange: '>=4.8.14',
          installed: true,
          enabled: true,
          type: 'local',
          version: '4.8.19',
          upToDate: true,
        }],
      },
    });
  });

  it('reports unavailable optional environment probes as partial capability', async () => {
    const adapter = createSillyTavernWorkshopAdapter(createHost({ Current: [] }));

    await expect(adapter.readEnvironment()).resolves.toEqual({
      coverage: { runtime: false, extensions: false },
      environment: { runtime: null, extensions: [] },
    });
  });

  it('captures a declared helper as missing without requiring version probes', async () => {
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      getCharacter: () => ({
        data: { extensions: { tavern_helper: {} } },
      }),
      isInstalledExtension: () => false,
    });

    await expect(adapter.readEnvironment()).resolves.toMatchObject({
      coverage: { extensions: true },
      environment: {
        extensions: [{
          id: 'JS-Slash-Runner',
          versionRange: '>=4.8.14',
          installed: false,
          enabled: false,
        }],
      },
    });
  });
});
