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
});
