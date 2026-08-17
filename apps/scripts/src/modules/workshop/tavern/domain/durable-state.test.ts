import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
  WORKSHOP_TAVERN_EXTRA_KEY,
  WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
  createWorkshopTavernControlEntry,
  decodeWorkshopTavernBindingEntry,
  decodeWorkshopTavernLedgerEntry,
} from './durable-state';

const installationId = '123e4567-e89b-42d3-a456-426614174000';
const characterId = 'character-avatar.png';
const sha256 = 'a'.repeat(64);

describe('Workshop Tavern durable state', () => {
  it('keeps relation and ledger controls separate and outside prompt fields', () => {
    const binding = createWorkshopTavernControlEntry('binding', 10, {
      kind: 'character-binding',
      installationId,
      characterId,
    });
    const ledger = createWorkshopTavernControlEntry('ledger', 11, {
      kind: 'installation-ledger',
      installationId,
      revision: 1,
      registry: {
        trustDomain: 'preview',
        generation: '1',
        indexSha256: sha256,
      },
      planHash: sha256,
      packages: [],
    });

    expect(binding.name).toBe(WORKSHOP_TAVERN_BINDING_ENTRY_NAME);
    expect(ledger.name).toBe(WORKSHOP_TAVERN_LEDGER_ENTRY_NAME);
    for (const entry of [binding, ledger]) {
      expect(entry.enabled).toBe(false);
      expect(entry.content).toBe('');
      expect(entry.probability).toBe(0);
      expect(entry.strategy.keys).toEqual([]);
      expect(entry.strategy.keysSecondary.keys).toEqual([]);
      expect(entry.recursion).toMatchObject({
        preventIncoming: true,
        preventOutgoing: true,
      });
    }
    const promptFields = JSON.stringify([
      binding.name,
      binding.content,
      binding.strategy,
      ledger.name,
      ledger.content,
      ledger.strategy,
    ]);
    expect(promptFields).not.toContain(installationId);
    expect(promptFields).not.toContain(characterId);
    expect(JSON.stringify(binding.extra)).toContain(installationId);
    expect(JSON.stringify(ledger.extra)).toContain(installationId);
  });

  it('decodes only exact control shapes and fails closed on future envelopes', () => {
    const binding = createWorkshopTavernControlEntry('binding', 10, {
      kind: 'character-binding',
      installationId,
      characterId,
    });
    expect(decodeWorkshopTavernBindingEntry(binding)).toEqual({
      kind: 'character-binding',
      installationId,
      characterId,
    });
    expect(decodeWorkshopTavernLedgerEntry(binding)).toBeNull();

    expect(decodeWorkshopTavernBindingEntry({
      ...binding,
      enabled: true,
    })).toBeNull();
    expect(decodeWorkshopTavernBindingEntry({
      ...binding,
      extra: {
        [WORKSHOP_TAVERN_EXTRA_KEY]: {
          schemaVersion: 2,
          data: {
            kind: 'character-binding',
            installationId,
            characterId,
          },
        },
      },
    })).toBeNull();
  });

  it('keeps old Character inventory readable and preserves new display names', () => {
    const ledger = {
      kind: 'installation-ledger' as const,
      installationId,
      revision: 1,
      registry: {
        trustDomain: 'preview' as const,
        generation: '1',
        indexSha256: sha256,
      },
      planHash: sha256,
      packages: [{
        packageId: 'mod:publisher.example',
        version: '1.0.0',
        artifactSha256: sha256,
        releaseDocumentSha256: sha256,
        entries: [{
          entryId: 'character-entry',
          kind: 'character' as const,
          displayName: '林雪\n别名',
        }],
      }],
    };
    const current = createWorkshopTavernControlEntry('ledger', 11, ledger);
    expect(decodeWorkshopTavernLedgerEntry(current)?.packages[0].entries[0])
      .toMatchObject({ kind: 'character', displayName: '林雪\n别名' });

    const old = createWorkshopTavernControlEntry('ledger', 11, {
      ...ledger,
      packages: ledger.packages.map((pkg) => ({
        ...pkg,
        entries: pkg.entries.map(({ displayName: _displayName, ...entry }) => (
          entry
        )),
      })),
    });
    expect(decodeWorkshopTavernLedgerEntry(old)?.packages[0].entries[0])
      .toEqual({ entryId: 'character-entry', kind: 'character' });
  });
});
