// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { workshopTavernCapturedComponentSelectionSchemaV1 } from '@daoyuan/domain/tavern';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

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
  workshopTavernInstallationLedgerDataSchemaV1,
} from './durable-state';

const installationId = '123e4567-e89b-42d3-a456-426614174000';
const characterId = 'character-avatar.png';
const sha256 = 'a'.repeat(64);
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
      displayName: '雪境奇谭',
      installationOwnership: 'automatic' as const,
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

function selectionFixture() {
  const selection = { kind: 'component-selection' as const, installationId, revision: 1,
    planHash: sha256, coreVersion: '5.3.0', cardManifestHash: `sha256:${'b'.repeat(64)}`,
    selectedComponentIds: ['daoyuan.example'],
  };
  const entry = createWorkshopTavernControlEntry('ledger', 11, exactLedger(), selection);
  return { entry, selection };
}

describe('Workshop Tavern durable state', () => {
  it('stores current component selection beside the package ledger', () => {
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

  it.each([undefined, null, 42, 'invalid'])('recovers hash-only V1 damage (%s) without rewriting storage or changing identity', (cardManifestHash) => {
    const { entry, selection } = selectionFixture();
    const damaged = { ...entry, extra: { ...entry.extra,
      [WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]: { schemaVersion: 1, data: { ...selection, cardManifestHash } },
    } };
    const before = JSON.stringify(damaged);
    const inspected = inspectWorkshopTavernComponentSelectionEntry(damaged);
    expect(inspected).toMatchObject({ status: 'valid', data: {
      ...selection, cardManifestHash: `sha256:${'0'.repeat(64)}`,
    } });
    if (inspected.status !== 'valid') throw new Error('Expected recovered selection');
    expect(workshopTavernCapturedComponentSelectionSchemaV1.safeParse(inspected.data).success).toBe(true);
    expect(JSON.stringify(damaged)).toBe(before);
    const written = createWorkshopTavernControlEntry('ledger', 11, exactLedger(), inspected.data);
    expect(inspectWorkshopTavernComponentSelectionEntry(written)).toEqual(inspected);
  });

  it.each([
    { coreVersion: '' }, { installationId: 'invalid' }, { revision: 0 }, { planHash: 'invalid' },
    { selectedComponentIds: ['invalid'] },
 { unexpected: true },
  ])('does not recover invalid identity or transaction fields: %j', (patch) => {
    const { entry, selection } = selectionFixture();
    expect(inspectWorkshopTavernComponentSelectionEntry({ ...entry, extra: { ...entry.extra,
      [WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]: {
        schemaVersion: 1, data: { ...selection, cardManifestHash: undefined, ...patch },
      },
    } })).toEqual({ status: 'invalid' });
  });

  it.each([true, false])('uses the same canonical component set for read and write (validHash=%s)', (validHash) => {
    const { entry, selection } = selectionFixture();
    const data = { ...selection, selectedComponentIds: ['daoyuan.b', 'daoyuan.a', 'daoyuan.b'],
      cardManifestHash: validHash ? selection.cardManifestHash : undefined };
    const stored = { ...entry, extra: { ...entry.extra,
      [WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]: { schemaVersion: 1, data },
    } };
    const before = JSON.stringify(stored);
    const read = inspectWorkshopTavernComponentSelectionEntry(stored);
    expect(read).toMatchObject({ status: 'valid', data: { selectedComponentIds: ['daoyuan.a', 'daoyuan.b'] } });
    if (read.status !== 'valid') throw new Error('Expected normalized selection');
    const written = createWorkshopTavernControlEntry('ledger', 11, exactLedger(), {
      ...read.data, selectedComponentIds: ['daoyuan.b', 'daoyuan.a', 'daoyuan.a'],
    });
    expect(inspectWorkshopTavernComponentSelectionEntry(written)).toEqual(read);
    expect(JSON.stringify(stored)).toBe(before);
  });

  it('never treats a future selection envelope as recoverable hash damage', () => {
    const { entry, selection } = selectionFixture();
    expect(inspectWorkshopTavernComponentSelectionEntry({ ...entry, extra: { ...entry.extra,
      [WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]: { schemaVersion: 999, data: { ...selection, cardManifestHash: undefined } },
    } })).toEqual({ status: 'invalid' });
  });

  it.each(['binding', 'ledger'] as const)('reads %s identity independently of inactive prompt settings', (kind) => {
    const entry = kind === 'binding'
      ? createWorkshopTavernControlEntry('binding', 10, { kind: 'character-binding', installationId, characterId })
      : createWorkshopTavernControlEntry('ledger', 11, exactLedger());
    const decode = kind === 'binding' ? decodeWorkshopTavernBindingEntry : decodeWorkshopTavernLedgerEntry;
    const edited = { ...entry, probability: 100,
      strategy: { ...entry.strategy, type: 'constant' as const, keys: ['user keyword'] },
      recursion: { ...entry.recursion, preventIncoming: false, preventOutgoing: false },
    };
    expect(decode(edited)).toEqual(decode(entry));
    expect(decode({ ...edited, enabled: true })).toBeNull();
    expect(decode({ ...edited, content: 'active prompt text' })).toBeNull();
    expect(decode({ ...edited, extra: {} })).toBeNull();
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

  it('writes ledger v3, reads shipped v1/v2, and excludes old Scripts writers', () => {
    const ledger = exactLedger();
    const current = createWorkshopTavernControlEntry('ledger', 11, ledger);
    expect(current.extra?.[WORKSHOP_TAVERN_EXTRA_KEY]).toMatchObject({
      schemaVersion: 3,
      data: ledger,
    });
    expect(decodeWorkshopTavernLedgerEntry(current)).toEqual(ledger);
    expect(toWorkshopTavernInstallationSummary(ledger)).toEqual({
      installationId: ledger.installationId,
      revision: ledger.revision,
      registry: ledger.registry,
      planHash: ledger.planHash,
      packages: ledger.packages,
    });
    for (const schemaVersion of [1, 2]) {
      expect(decodeWorkshopTavernLedgerEntry(ledgerEntryWithEnvelope({
        schemaVersion,
        data: ledger,
      }))).toEqual(ledger);
    }
    for (const schemaVersion of [1, 2]) {
      const shippedReader = createCurrentVersionedEnvelopeCodec({
        schemaVersion,
        dataSchema: workshopTavernInstallationLedgerDataSchemaV1,
      });
      expect(shippedReader.safeDecode(current.extra?.[WORKSHOP_TAVERN_EXTRA_KEY]).success)
        .toBe(false);
    }
    expect(decodeWorkshopTavernLedgerEntry(ledgerEntryWithEnvelope({
      schemaVersion: 99,
      data: ledger,
    }))).toBeNull();
  });

  it('records managed script IDs only in ledger v3', () => {
    const base = exactLedger();
    const ledger = {
      ...base,
      packages: [{
        ...base.packages[0]!,
        entries: [
          ...base.packages[0]!.entries,
          {
            entryId: 'status-script',
            kind: 'script' as const,
            scriptId: '0b9cf35f-0a1e-4bb4-9e2d-1f6d1c2c7f4a',
          },
        ],
      }],
    };
    const entry = createWorkshopTavernControlEntry('ledger', 11, ledger);
    expect(entry.extra?.[WORKSHOP_TAVERN_EXTRA_KEY]).toMatchObject({ schemaVersion: 3 });
    expect(decodeWorkshopTavernLedgerEntry(entry)).toEqual(ledger);
    // A script inventory entry under an older envelope is not a shipped shape.
    expect(decodeWorkshopTavernLedgerEntry(ledgerEntryWithEnvelope({
      schemaVersion: 2,
      data: ledger,
    }))).toBeNull();
  });

  it('reads frozen shipped v2 ledger bytes with image metadata', () => {
    // Frozen envelope of the released ledger v2 writer (image metadata rollout).
    const frozenShippedLedgerV2Envelope = {
      schemaVersion: 2,
      data: {
        kind: 'installation-ledger',
        installationId,
        revision: 3,
        registry: { trustDomain: 'production', generation: '42', indexSha256: sha256 },
        planHash: sha256,
        packages: [{
          packageId: 'mod:publisher.example',
          displayName: '雪境奇谭',
          installationOwnership: 'automatic',
          version: '1.2.0',
          artifactSha256: sha256,
          releaseDocumentSha256: sha256,
          entries: [
            {
              entryId: 'character-entry',
              kind: 'character',
              displayName: '林雪',
              images: [{ url: imageUrl, theme: 'default', tags: ['portrait'], comment: '默认立绘' }],
            },
            { entryId: 'lore-entry', kind: 'worldbook', displayName: '雪境', images: [] },
            { entryId: 'regex-entry', kind: 'regex', regexId: '5f0c6a8e-3b7d-4c2a-9e1f-7a6b5c4d3e2f' },
          ],
        }],
      },
    } as const;
    expect(decodeWorkshopTavernLedgerEntry(ledgerEntryWithEnvelope(frozenShippedLedgerV2Envelope)))
      .toEqual(frozenShippedLedgerV2Envelope.data);
  });

  it('reads frozen shipped v1 ledger and component selection bytes', () => {
    // Frozen envelope bytes of the released writer (revision e693288); the
    // surrounding worldbook control entry is only a transport carrier.
    const frozenShippedLedgerV1Envelope = {
      schemaVersion: 1,
      data: {
        kind: 'installation-ledger',
        installationId,
        revision: 1,
        registry: { trustDomain: 'preview', generation: '1', indexSha256: sha256 },
        planHash: sha256,
        packages: [{
          packageId: 'mod:publisher.example',
          displayName: '雪境奇谭',
          installationOwnership: 'automatic',
          version: '1.0.0',
          artifactSha256: sha256,
          releaseDocumentSha256: sha256,
          entries: [],
        }],
      },
    } as const;
    expect(decodeWorkshopTavernLedgerEntry(ledgerEntryWithEnvelope(frozenShippedLedgerV1Envelope)))
      .toMatchObject({
        kind: 'installation-ledger',
        installationId,
        packages: [{
          packageId: 'mod:publisher.example',
          installationOwnership: 'automatic',
          entries: [],
        }],
      });

    const frozenShippedSelectionV1Envelope = {
      schemaVersion: 1,
      data: {
        kind: 'component-selection',
        installationId,
        revision: 1,
        planHash: sha256,
        coreVersion: '5.3.0',
        cardManifestHash: `sha256:${'b'.repeat(64)}`,
        selectedComponentIds: ['daoyuan.example'],
      },
    } as const;
    const selectionEntry = {
      ...createWorkshopTavernControlEntry('ledger', 11, exactLedger()),
      extra: { [WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]: frozenShippedSelectionV1Envelope },
    };
    expect(inspectWorkshopTavernComponentSelectionEntry(selectionEntry)).toEqual({
      status: 'valid',
      data: frozenShippedSelectionV1Envelope.data,
    });
  });
});
