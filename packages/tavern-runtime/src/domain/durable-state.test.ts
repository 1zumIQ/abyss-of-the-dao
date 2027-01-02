import { injectionId } from '@daoyuan/content/workshop-identity';
// @vitest-environment node

import { workshopTavernCapturedComponentSelectionSchemaV1 } from '@daoyuan/domain/tavern';
import { describe, expect, it } from 'vitest';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

import {
  WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
  WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY,
  WORKSHOP_TAVERN_EXTRA_KEY,
  WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS,
  WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
  createWorkshopTavernControlEntry,
  decodeWorkshopTavernBindingEntry,
  decodeWorkshopTavernLedgerEntry,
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
    replacements: [] as {
      target: { packageId: string; entryId: string };
      kind: 'character' | 'worldbook' | 'regex' | 'script';
      ownerVersion: string;
      declarations: { packageId: string; version: string; entryId: string }[];
      images?: { url: string; theme: string; tags: string[]; comment: string }[];
    }[],
  };
}

/** The Ledger without the replacement records an earlier writer had no field for. */
function shippedLedgerData<Ledger extends Readonly<{ replacements: unknown }>>(ledger: Ledger): Omit<Ledger, 'replacements'> {
  const { replacements: _replacements, ...data } = ledger;
  return data;
}

/** A Ledger where an art package and a patch-only package patch another package's character. */
function replacedLedger() {
  const ledger = exactLedger();
  return {
    ...ledger,
    packages: [...ledger.packages, {
      packageId: 'mod:publisher.art',
      displayName: '立绘包',
      installationOwnership: 'automatic' as const,
      version: '1.0.0',
      artifactSha256: sha256,
      releaseDocumentSha256: sha256,
      // A release that only patches other entries has no inventory of its own.
      entries: [],
    }],
    replacements: [{
      target: { packageId: 'mod:publisher.example', entryId: 'character-entry' },
      kind: 'character' as const,
      ownerVersion: '1.0.0',
      declarations: [{ packageId: 'mod:publisher.art', version: '1.0.0', entryId: 'art-patch' }],
      images: [
        { url: imageUrl, theme: 'default', tags: ['portrait'], comment: '默认立绘' },
        { url: 'https://images.example/winter.webp', theme: 'Winter', tags: ['outdoor'], comment: '冬装' },
      ],
    }],
  };
}

function ledgerEntryWithEnvelope(envelope: unknown) {
  return {
    ...createWorkshopTavernControlEntry('ledger', 11, exactLedger()),
    extra: { [WORKSHOP_TAVERN_EXTRA_KEY]: envelope },
  };
}

// Frozen envelope bytes of the released component selection writer (revision
// e693288). No runtime writes or reads the sidecar any more.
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

describe('Workshop Tavern durable state', () => {
  it.each([
    ['the shipped v1 sidecar', frozenShippedSelectionV1Envelope],
    ['a sidecar for another revision', { ...frozenShippedSelectionV1Envelope, data: { ...frozenShippedSelectionV1Envelope.data, revision: 9 } }],
    ['a damaged sidecar', { schemaVersion: 1, data: { kind: 'component-selection', cardManifestHash: null } }],
    ['a future sidecar', { schemaVersion: 999, data: {} }],
    ['a non-envelope sidecar', 'invalid'],
  ])('ignores %s an earlier runtime left on the Ledger entry', (_name, sidecar) => {
    const ledger = exactLedger();
    const written = createWorkshopTavernControlEntry('ledger', 11, ledger);
    const stored = {
      ...written,
      extra: { ...written.extra, [WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]: sidecar },
    };
    // The Ledger reads as written: the sidecar neither fails nor changes it.
    expect(decodeWorkshopTavernLedgerEntry(stored)).toEqual(ledger);
    // The writer never writes the key, so the next rewrite drops it.
    expect(Object.keys(written.extra ?? {})).toEqual([WORKSHOP_TAVERN_EXTRA_KEY]);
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
      replacements: [],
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

  it('records character IDs up to the host identity limit', () => {
    // A pin, not capacity evidence: Bindings already persisted rely on this bound.
    expect(WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS.characterId).toBe(1_024);
    const binding = (id: string) => createWorkshopTavernControlEntry('binding', 10, {
      kind: 'character-binding',
      installationId,
      characterId: id,
    });
    const longest = 'c'.repeat(WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS.characterId);
    expect(decodeWorkshopTavernBindingEntry(binding(longest))?.characterId).toBe(longest);
    expect(() => binding(`${longest}c`)).toThrow();
  });

  it('writes a scriptless ledger as shipped v2 and reads v1/v2/v3/v4 without replacements', () => {
    const ledger = exactLedger();
    const current = createWorkshopTavernControlEntry('ledger', 11, ledger);
    expect(toWorkshopTavernInstallationSummary(ledger)).toEqual({
      installationId: ledger.installationId,
      revision: ledger.revision,
      registry: ledger.registry,
      planHash: ledger.planHash,
      packages: ledger.packages,
      replacements: [],
    });
    for (const schemaVersion of [1, 2, 3, 4]) {
      expect(decodeWorkshopTavernLedgerEntry(ledgerEntryWithEnvelope({
        schemaVersion,
        data: shippedLedgerData(ledger),
      }))).toEqual(ledger);
    }
    // A Scripts runtime released before script support reads it after a rollback.
    const shippedReader = createCurrentVersionedEnvelopeCodec({
      schemaVersion: 2,
      dataSchema: workshopTavernInstallationLedgerDataSchemaV1,
    });
    expect(shippedReader.decode(current.extra?.[WORKSHOP_TAVERN_EXTRA_KEY]).data).toEqual(shippedLedgerData(ledger));
    expect(decodeWorkshopTavernLedgerEntry(ledgerEntryWithEnvelope({
      schemaVersion: 99,
      data: ledger,
    }))).toBeNull();
  });

  it('writes the exact Ledger bytes of the shipped v2 writer for a scriptless inventory, without its sidecar', () => {
    // Golden bytes from the shipped Ledger v2 writer at bd3063dbe, before script support.
    const shippedV2ControlEntry = '{"uid":7,"name":"DaoYuan Workshop · Installation Ledger","enabled":false,"strategy":{"type":"selective","keys":[],"keysSecondary":{"logic":"and_any","keys":[]},"scanDepth":"same_as_global"},"position":{"type":"at_depth","role":"system","depth":4,"order":100},"content":"","probability":0,"recursion":{"preventIncoming":true,"preventOutgoing":true,"delayUntil":null},"effect":{"sticky":null,"cooldown":null,"delay":null},"outletName":"","group":"","groupOverride":false,"groupWeight":100,"useGroupScoring":"same_as_global","matchWholeWords":null,"caseSensitive":null,"automationId":"","matchPersonaDescription":false,"matchCharacterDescription":false,"matchCharacterPersonality":false,"matchCharacterDepthPrompt":false,"matchScenario":false,"matchCreatorNotes":false,"triggers":[],"ignoreBudget":false,"extra":{"daoyuanWorkshop":{"schemaVersion":2,"data":{"kind":"installation-ledger","installationId":"01234567-89ab-4cde-8f01-23456789abcd","revision":3,"registry":{"trustDomain":"production","generation":"12","indexSha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"planHash":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","packages":[{"packageId":"mod:publisher.example","displayName":"道源示例","installationOwnership":"automatic","version":"1.0.0","artifactSha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","releaseDocumentSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","entries":[{"entryId":"worldbook-entry","displayName":"欧阳灵","images":[],"kind":"worldbook"},{"entryId":"character-entry","displayName":"角色","images":[],"kind":"character"},{"entryId":"regex-entry","kind":"regex","regexId":"11111111-2222-4333-8444-555555555555"}]}]}},"daoyuanWorkshopComponentSelection":{"schemaVersion":1,"data":{"kind":"component-selection","installationId":"01234567-89ab-4cde-8f01-23456789abcd","revision":3,"planHash":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","coreVersion":"5.3.0","cardManifestHash":"sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","selectedComponentIds":["daoyuan.a"]}}}}';
    const ledger = {
      kind: 'installation-ledger' as const,
      installationId: '01234567-89ab-4cde-8f01-23456789abcd',
      revision: 3,
      registry: { trustDomain: 'production' as const, generation: '12', indexSha256: 'a'.repeat(64) },
      planHash: 'e'.repeat(64),
      packages: [{
        packageId: 'mod:publisher.example',
        displayName: '道源示例',
        installationOwnership: 'automatic' as const,
        version: '1.0.0',
        artifactSha256: 'b'.repeat(64),
        releaseDocumentSha256: 'c'.repeat(64),
        entries: [
          { entryId: 'worldbook-entry', kind: 'worldbook' as const, displayName: '欧阳灵', images: [] },
          { entryId: 'character-entry', kind: 'character' as const, displayName: '角色', images: [] },
          { entryId: 'regex-entry', kind: 'regex' as const, regexId: '11111111-2222-4333-8444-555555555555' },
        ],
      }],
      replacements: [],
    };
    // That writer also wrote the component selection sidecar beside the
    // Ledger; the current writer leaves it out and changes nothing else.
    const shipped = JSON.parse(shippedV2ControlEntry) as { extra: Record<string, unknown> };
    expect(Object.keys(shipped.extra)).toEqual([WORKSHOP_TAVERN_EXTRA_KEY, WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]);
    delete shipped.extra[WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY];

    expect(JSON.stringify(createWorkshopTavernControlEntry('ledger', 7, ledger)))
      .toBe(JSON.stringify(shipped));
    // The shipped bytes, sidecar included, still read as that Ledger.
    expect(decodeWorkshopTavernLedgerEntry(JSON.parse(shippedV2ControlEntry))).toEqual(ledger);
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
    // Shipped v2 cannot hold the script, so an earlier runtime rejects the Ledger.
    for (const schemaVersion of [1, 2]) {
      const shippedReader = createCurrentVersionedEnvelopeCodec({
        schemaVersion,
        dataSchema: workshopTavernInstallationLedgerDataSchemaV1,
      });
      expect(shippedReader.safeDecode(entry.extra?.[WORKSHOP_TAVERN_EXTRA_KEY]).success).toBe(false);
    }
    // A script inventory entry under an older envelope is not a shipped shape.
    expect(decodeWorkshopTavernLedgerEntry(ledgerEntryWithEnvelope({
      schemaVersion: 2,
      data: shippedLedgerData(ledger),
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
      .toEqual({ ...frozenShippedLedgerV2Envelope.data, replacements: [] });
  });

  it('reads frozen shipped v1 ledger bytes and recognizes and ignores the shipped v1 sidecar', () => {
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
    const ledgerEntry = ledgerEntryWithEnvelope(frozenShippedLedgerV1Envelope);
    expect(decodeWorkshopTavernLedgerEntry(ledgerEntry))
      .toMatchObject({
        kind: 'installation-ledger',
        installationId,
        packages: [{
          packageId: 'mod:publisher.example',
          installationOwnership: 'automatic',
          entries: [],
        }],
        replacements: [],
      });

    // The frozen codec still recognizes the shipped sidecar bytes ...
    expect(createCurrentVersionedEnvelopeCodec({
      schemaVersion: 1,
      dataSchema: workshopTavernCapturedComponentSelectionSchemaV1,
    }).decode(frozenShippedSelectionV1Envelope).data)
      .toEqual(frozenShippedSelectionV1Envelope.data);
    // ... and the Ledger they sit beside reads exactly as without them.
    expect(decodeWorkshopTavernLedgerEntry({
      ...ledgerEntry,
      extra: { ...ledgerEntry.extra, [WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]: frozenShippedSelectionV1Envelope },
    })).toEqual(decodeWorkshopTavernLedgerEntry(ledgerEntry));
  });

  it('distinguishes a confirmed removal of every bundle from a legacy package list', () => {
    const ledger = { ...exactLedger(), packages: [], installedBuiltinDlcs: [], coreVersion: '5.7.0' };
    const entry = createWorkshopTavernControlEntry('ledger', 11, ledger);
    expect(entry.extra?.[WORKSHOP_TAVERN_EXTRA_KEY]).toEqual({ schemaVersion: 5, data: ledger });
    const recovered = decodeWorkshopTavernLedgerEntry(entry);
    expect(recovered).toEqual(ledger);
    expect(toWorkshopTavernInstallationSummary(recovered!).installedBuiltinDlcs).toEqual([]);
  });

  it('records only explicit exclusions in Ledger v6 and rejects contradictory membership', () => {
    const ledger = { ...exactLedger(), installedBuiltinDlcs: [], excludedBuiltinDlcs: [injectionId], coreVersion: '5.7.0' };
    const entry = createWorkshopTavernControlEntry('ledger', 11, ledger);
    expect(entry.extra?.[WORKSHOP_TAVERN_EXTRA_KEY]).toEqual({ schemaVersion: 6, data: ledger });
    const recovered = decodeWorkshopTavernLedgerEntry(entry);
    expect(recovered).toEqual(ledger);
    expect(toWorkshopTavernInstallationSummary(recovered!).excludedBuiltinDlcs).toEqual([injectionId]);
    const invalid = { schemaVersion: 6, data: { ...ledger, installedBuiltinDlcs: [injectionId] } };
    expect(decodeWorkshopTavernLedgerEntry({ ...entry, extra: { [WORKSHOP_TAVERN_EXTRA_KEY]: invalid } })).toBeNull();
  });

  it('keeps which built-in DLCs only a dependency required', () => {
    const ledger = { ...exactLedger(), packages: [], installedBuiltinDlcs: [injectionId], automaticBuiltinDlcs: [injectionId], coreVersion: '5.7.0' };
    const entry = createWorkshopTavernControlEntry('ledger', 11, ledger);
    expect(decodeWorkshopTavernLedgerEntry(entry)).toEqual(ledger);
    expect(toWorkshopTavernInstallationSummary(ledger).automaticBuiltinDlcs).toEqual([injectionId]);
    const stray = { ...entry, extra: { [WORKSHOP_TAVERN_EXTRA_KEY]: { schemaVersion: 5, data: { ...ledger, installedBuiltinDlcs: [] } } } };
    expect(decodeWorkshopTavernLedgerEntry(stray)).toBeNull();
  });

  it('records replacements in Ledger v5 when bundle membership is unknown', () => {
    const plain = exactLedger();
    expect(createWorkshopTavernControlEntry('ledger', 11, plain).extra?.[WORKSHOP_TAVERN_EXTRA_KEY])
      .toMatchObject({ schemaVersion: 2, data: shippedLedgerData(plain) });
    // A patch-only package alone keeps the earlier version: it has an empty inventory.
    const patchOnly = { ...replacedLedger(), replacements: [] };
    expect(createWorkshopTavernControlEntry('ledger', 11, patchOnly).extra?.[WORKSHOP_TAVERN_EXTRA_KEY])
      .toMatchObject({ schemaVersion: 2 });

    const ledger = replacedLedger();
    const entry = createWorkshopTavernControlEntry('ledger', 11, ledger);
    const envelope = entry.extra?.[WORKSHOP_TAVERN_EXTRA_KEY];
    expect(envelope).toEqual({ schemaVersion: 5, data: ledger });
    expect(decodeWorkshopTavernLedgerEntry(entry)).toEqual(ledger);
    expect(toWorkshopTavernInstallationSummary(ledger).replacements).toEqual(ledger.replacements);
    // A runtime released before replacements rejects the Ledger instead of dropping them.
    for (const schemaVersion of [1, 2]) {
      expect(createCurrentVersionedEnvelopeCodec({
        schemaVersion,
        dataSchema: workshopTavernInstallationLedgerDataSchemaV1,
      }).safeDecode(envelope).success).toBe(false);
    }
    // A replacement record under an earlier envelope is not a shipped shape.
    expect(decodeWorkshopTavernLedgerEntry(ledgerEntryWithEnvelope({ schemaVersion: 4, data: ledger })))
      .toBeNull();
  });
});
