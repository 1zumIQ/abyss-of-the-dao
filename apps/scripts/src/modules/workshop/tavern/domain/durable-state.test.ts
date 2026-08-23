import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
  WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY,
  WORKSHOP_TAVERN_EXTRA_KEY,
  WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
  createWorkshopTavernControlEntry,
  decodeWorkshopTavernBindingEntry,
  decodeWorkshopTavernLedgerEntry,
  inspectWorkshopTavernComponentSelectionEntry,
  toWorkshopTavernInstallationSummary,
} from './durable-state';

const installationId = '123e4567-e89b-42d3-a456-426614174000';
const characterId = 'character-avatar.png';
const sha256 = 'a'.repeat(64);
const assetId = 'asset_018f0f24-7b6c-7a11-8bc4-121212121212';
const imageUrl = 'https://images.example/portrait.webp';

function exactLedger() {
  return {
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
        images: [{
          url: imageUrl,
          theme: 'default',
          tags: ['portrait'],
          comment: '默认立绘',
        }],
      }],
    }],
  };
}

function ledgerEntryWithEnvelope(envelope: unknown) {
  return {
    ...createWorkshopTavernControlEntry('ledger', 11, exactLedger()),
    extra: { [WORKSHOP_TAVERN_EXTRA_KEY]: envelope },
  };
}

describe('Workshop Tavern durable state', () => {
  it('stores current component selection beside the unchanged package ledger', () => {
    const ledger = exactLedger();
    const selection = {
      kind: 'component-selection' as const,
      installationId,
      revision: ledger.revision,
      planHash: ledger.planHash,
      coreVersion: '5.3.0',
      cardManifestHash: `sha256:${'b'.repeat(64)}`,
      selectedComponentIds: ['daoyuan.status.mvu'],
    };
    const entry = createWorkshopTavernControlEntry(
      'ledger',
      11,
      ledger,
      selection,
    );

    expect(entry.extra?.[WORKSHOP_TAVERN_EXTRA_KEY]).toMatchObject({
      schemaVersion: 3,
      data: ledger,
    });
    expect(entry.extra?.[WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY])
      .toMatchObject({ schemaVersion: 1, data: selection });
    expect(decodeWorkshopTavernLedgerEntry(entry)).toEqual(ledger);
    expect(inspectWorkshopTavernComponentSelectionEntry(entry)).toEqual({
      status: 'valid',
      data: selection,
    });

    const withoutSelection = createWorkshopTavernControlEntry('ledger', 12, ledger);
    expect(inspectWorkshopTavernComponentSelectionEntry(withoutSelection))
      .toEqual({ status: 'missing' });
    expect(inspectWorkshopTavernComponentSelectionEntry({
      ...entry,
      extra: {
        ...entry.extra,
        [WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]: {
          schemaVersion: 2,
          data: selection,
        },
      },
    })).toEqual({ status: 'invalid' });
  });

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

  it('writes only exact-image ledger v3', () => {
    const ledger = exactLedger();
    const current = createWorkshopTavernControlEntry('ledger', 11, ledger);
    expect(current.extra?.[WORKSHOP_TAVERN_EXTRA_KEY]).toMatchObject({
      schemaVersion: 3,
    });
    expect(decodeWorkshopTavernLedgerEntry(current)).toEqual(ledger);
  });

  it('migrates strict ledger v1 to a complete nullable inventory', () => {
    const historicalData = {
      kind: 'installation-ledger',
      installationId,
      revision: 1,
      registry: exactLedger().registry,
      planHash: sha256,
      packages: [{
        packageId: 'mod:publisher.example',
        version: '1.0.0',
        artifactSha256: sha256,
        releaseDocumentSha256: sha256,
        entries: [{
          entryId: 'worldbook-entry',
          kind: 'worldbook',
        }, {
          entryId: 'character-entry',
          kind: 'character',
          displayName: '林雪\n别名',
        }, {
          entryId: 'regex-entry',
          kind: 'regex',
          regexId: installationId,
        }],
      }],
    };
    const historical = ledgerEntryWithEnvelope({
      schemaVersion: 1,
      data: historicalData,
    });
    const decoded = decodeWorkshopTavernLedgerEntry(historical);
    expect(decoded?.packages).toEqual([{
      packageId: 'mod:publisher.example',
      version: '1.0.0',
      artifactSha256: sha256,
      releaseDocumentSha256: sha256,
      entries: [{
        entryId: 'worldbook-entry',
        kind: 'worldbook',
        displayName: null,
        images: null,
      }, {
        entryId: 'character-entry',
        kind: 'character',
        displayName: '林雪\n别名',
        images: null,
      }, {
        entryId: 'regex-entry',
        kind: 'regex',
        regexId: installationId,
      }],
    }]);
    expect(toWorkshopTavernInstallationSummary(decoded!).packages)
      .toEqual(decoded!.packages);
    expect(() => createWorkshopTavernControlEntry(
      'ledger',
      12,
      decoded!,
    )).toThrow();
    expect(decodeWorkshopTavernLedgerEntry(ledgerEntryWithEnvelope({
      schemaVersion: 1,
      data: { ...historicalData, unsupported: true },
    }))).toBeNull();
  });

  it('migrates strict asset-reference ledger v2 without claiming image reuse', () => {
    const legacyData = {
      kind: 'installation-ledger',
      installationId,
      revision: 1,
      registry: exactLedger().registry,
      planHash: sha256,
      packages: [{
        packageId: 'mod:publisher.example',
        version: '1.0.0',
        artifactSha256: sha256,
        releaseDocumentSha256: sha256,
        imageAssets: { [assetId]: imageUrl },
        entries: [{
          entryId: 'worldbook-entry',
          kind: 'worldbook',
        }, {
          entryId: 'character-entry',
          kind: 'character',
          displayName: '林雪\n别名',
          images: [{ assetId, theme: 'default' }],
        }, {
          entryId: 'regex-entry',
          kind: 'regex',
          regexId: installationId,
        }],
      }],
    };
    const decoded = decodeWorkshopTavernLedgerEntry(ledgerEntryWithEnvelope({
      schemaVersion: 2,
      data: legacyData,
    }));
    expect(decoded?.packages).toEqual([{
      packageId: 'mod:publisher.example',
      version: '1.0.0',
      artifactSha256: sha256,
      releaseDocumentSha256: sha256,
      entries: [{
        entryId: 'worldbook-entry',
        kind: 'worldbook',
        displayName: null,
        images: null,
      }, {
        entryId: 'character-entry',
        kind: 'character',
        displayName: '林雪\n别名',
        images: null,
      }, {
        entryId: 'regex-entry',
        kind: 'regex',
        regexId: installationId,
      }],
    }]);
    expect(decodeWorkshopTavernLedgerEntry(ledgerEntryWithEnvelope({
      schemaVersion: 2,
      data: {
        ...legacyData,
        packages: legacyData.packages.map((pkg) => ({
          ...pkg,
          imageAssets: {},
        })),
      },
    }))).toBeNull();
  });

  it('reads exact-image ledger v2 without loss and rejects future versions', () => {
    const ledger = exactLedger();
    expect(decodeWorkshopTavernLedgerEntry(ledgerEntryWithEnvelope({
      schemaVersion: 2,
      data: ledger,
    }))).toEqual(ledger);
    expect(decodeWorkshopTavernLedgerEntry(ledgerEntryWithEnvelope({
      schemaVersion: 4,
      data: ledger,
    }))).toBeNull();
  });
});
