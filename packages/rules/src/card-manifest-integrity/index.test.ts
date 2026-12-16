import { describe, expect, it } from 'vitest';

import {
  normalizeCardManifest,
  type CardBuiltinEntry,
  type CardManifestData,
  type CardManifestDataV1,
} from '@daoyuan/domain/card-manifest';
import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from '@daoyuan/domain/card-manifest/testing/v52-partial-manifest';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';

import {
  CardManifestCatalogIntegrityError,
  createCardManifestExactNameIndex,
  validateCardManifestCatalogIntegrity,
  validateCardManifestCatalogTargetIntegrity,
  validateCardManifestCoreIntegrity,
  validateCardManifestCoreTargetIntegrity,
  validateDecodedCardManifestCoreIntegrity,
  validatePersistedCardManifestIntegrity,
} from './index';

const { componentIds, dlcPackageId, members } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
const shippedV1: CardManifestDataV1 = V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data;
const contentHash = `sha256:${'0'.repeat(64)}`;

function poolRegex(entryId: string, index: number): CardBuiltinEntry {
  const sourceId = `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
  const sourceName = `pool ${index}`;
  return {
    entryId,
    kind: 'regex',
    provenance: 'source-backed',
    defaultEnabled: true,
    sourceBinding: { sourceType: 'regex', sourceId, sourceName, contentHash },
    tavernRegex: {
      id: sourceId,
      scriptName: sourceName,
      enabled: true,
      findRegex: `[SLOT${index}]`,
      replaceString: '',
      trimStrings: [],
      source: { userInput: false, aiOutput: true, slashCommand: false, worldInfo: false, reasoning: false },
      destination: { display: false, prompt: true },
      runOnEdit: false,
      minDepth: null,
      maxDepth: null,
    },
  };
}

/** A single-core 5.2.0 card: the shipped fixture's entries plus the eight character-pool Regex. */
function singleCore(): CardManifestData {
  const normalized = normalizeCardManifest(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE);
  return {
    ...normalized,
    entries: [
      ...normalized.entries,
      ...members.map(({ sourceEntryId }, index) => poolRegex(sourceEntryId, index + 1)),
    ],
    entryGroups: [
      ...normalized.entryGroups,
      {
        id: 'daoyuan.regex.character_pools',
        displayName: 'Character pools',
        description: '',
        memberEntryIds: members.map(({ sourceEntryId }) => sourceEntryId),
      },
    ],
  };
}

function rejects(run: () => unknown, message: RegExp): void {
  expect(run).toThrow(CardManifestCatalogIntegrityError);
  expect(run).toThrow(message);
}

describe('historical v1 CardManifest integrity', () => {
  it('keeps admitting a shipped manifest exactly as published', () => {
    expect(validateCardManifestCatalogIntegrity(shippedV1)).toEqual(shippedV1);
    expect(validateCardManifestCatalogTargetIntegrity(shippedV1).manifest).toEqual(shippedV1);
  });

  it('reads external package relations as resolution reads them', () => {
    const bridge = (dependencies: Record<string, string>, conflicts: Record<string, string> = {}) => [{
      id: 'dlc:daoyuan.bridge',
      dependencies,
      conflicts,
    }];
    // A dependency on another component requires the core; a component
    // conflict makes the release ineligible rather than the catalog invalid.
    expect(() => validateCardManifestCatalogIntegrity(
      shippedV1,
      bridge({ 'daoyuan.桃花灼灼': '^5.2.0' }, { 'daoyuan.realm.immortal': '<5.4.0' }),
    )).not.toThrow();
    // The character-injection component is the official DLC now.
    rejects(
      () => validateCardManifestCatalogTargetIntegrity(shippedV1, bridge({ [componentIds.workshop]: '^5.2.0' })),
      /Unknown dependency target dlc:daoyuan\.workshop_character_pool declared by dlc:daoyuan\.bridge/u,
    );
    expect(() => validateCardManifestCatalogTargetIntegrity(shippedV1, [
      ...bridge({ [componentIds.workshop]: '^5.2.0' }),
      { id: dlcPackageId, dependencies: { 'daoyuan.core': '5.2.0' }, conflicts: {} },
    ])).not.toThrow();
    rejects(
      () => validateCardManifestCatalogTargetIntegrity(shippedV1, bridge({ 'dlc:daoyuan.absent': '^1.0.0' })),
      /Unknown dependency target dlc:daoyuan\.absent/u,
    );
  });
});

describe('single-core CardManifest integrity', () => {
  it('admits one core with Entry Groups and every character-pool target', () => {
    const manifest = singleCore();
    expect(validateCardManifestCoreIntegrity(manifest)).toEqual(manifest);
    expect(validatePersistedCardManifestIntegrity({ schemaVersion: 2, data: manifest })).toEqual(manifest);
  });

  it('lets one entry belong to several groups', () => {
    const manifest = singleCore();
    const shared = members[0].sourceEntryId;
    expect(() => validateDecodedCardManifestCoreIntegrity({
      ...manifest,
      entryGroups: [
        ...manifest.entryGroups,
        { id: 'daoyuan.regex.random_npc', displayName: 'Random NPC', description: '', memberEntryIds: [shared] },
      ],
    })).not.toThrow();
  });

  it('rejects duplicate entries, groups naming unknown entries and a group named for the core', () => {
    const manifest = singleCore();
    const group = { id: 'daoyuan.extra', displayName: 'Extra', description: '', memberEntryIds: [members[0].sourceEntryId] };
    rejects(
      () => validateDecodedCardManifestCoreIntegrity({ ...manifest, entries: [...manifest.entries, manifest.entries[0]!] }),
      /Duplicate managed entry ID/u,
    );
    rejects(
      () => validateDecodedCardManifestCoreIntegrity({
        ...manifest,
        entryGroups: [{ ...group, memberEntryIds: ['daoyuan.regex.absent'] }],
      }),
      /names unknown entry daoyuan\.regex\.absent/u,
    );
    rejects(
      () => validateDecodedCardManifestCoreIntegrity({ ...manifest, entryGroups: [{ ...group, id: 'daoyuan.core' }] }),
      /core ID/u,
    );
    rejects(
      () => validateDecodedCardManifestCoreIntegrity({ ...manifest, entryGroups: [group, group] }),
      /Duplicate Entry Group ID/u,
    );
    // The published schema rejects the same defects before decoding.
    rejects(
      () => validateCardManifestCoreIntegrity({ ...manifest, entryGroups: [{ ...group, id: 'daoyuan.core' }] }),
      /structurally invalid/u,
    );
  });

  it('requires each character-pool target to be a built-in Regex with its Tavern target', () => {
    const manifest = singleCore();
    const [first] = members;
    rejects(
      () => validateDecodedCardManifestCoreIntegrity({
        ...manifest,
        entries: manifest.entries.filter(({ entryId }) => entryId !== first.sourceEntryId),
        entryGroups: [],
      }),
      new RegExp(`Character-pool target ${first.sourceEntryId} is not a built-in Regex of core 5\\.2\\.0`, 'u'),
    );
    rejects(
      () => validateDecodedCardManifestCoreIntegrity({
        ...manifest,
        entries: manifest.entries.map((entry) => {
          if (entry.entryId !== first.sourceEntryId) return entry;
          const { tavernRegex: _tavernRegex, ...withoutTarget } = entry as Extract<CardBuiltinEntry, { tavernRegex?: unknown }>;
          return withoutTarget;
        }),
      }),
      /Character-pool target/u,
    );
    // A shipped v1 card of a supported core version normalizes to the same
    // check, so a manifest lacking the targets cannot become a single core.
    rejects(
      () => validatePersistedCardManifestIntegrity(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE),
      /Character-pool target/u,
    );
  });

  it('checks the targets for every core version the character-pool contract supports', () => {
    const manifest = singleCore();
    const withoutTargets = {
      ...manifest,
      entries: manifest.entries.filter(({ entryId }) => !members.some(({ sourceEntryId }) => sourceEntryId === entryId)),
      entryGroups: [],
    };
    for (const coreVersion of WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.coreVersions) {
      expect(() => validateDecodedCardManifestCoreIntegrity({ ...manifest, coreVersion })).not.toThrow();
      rejects(() => validateDecodedCardManifestCoreIntegrity({ ...withoutTargets, coreVersion }), /Character-pool target/u);
    }
    // A card the DLC does not support needs none of them.
    expect(() => validateDecodedCardManifestCoreIntegrity({ ...withoutTargets, coreVersion: '5.1.0' })).not.toThrow();
  });

  it('reads external package relations through the historical relation mapping', () => {
    const manifest = singleCore();
    const node = (id: string, dependencies: Record<string, string>, conflicts: Record<string, string> = {}) => ({
      id,
      dependencies,
      conflicts,
    });
    expect(() => validateCardManifestCoreIntegrity(manifest, [
      node('dlc:daoyuan.direct', { 'daoyuan.core': '^5.2.0' }),
      // A retired component dependency requires the core.
      node('dlc:daoyuan.historical', { 'daoyuan.realm.xuantian': '^5.2.0' }, { 'daoyuan.realm.immortal': '<5.4.0' }),
      node(dlcPackageId, { 'daoyuan.core': '5.2.0' }),
      node('dlc:daoyuan.pool', { [componentIds.workshop]: '^5.2.0' }),
    ])).not.toThrow();
    rejects(
      () => validateCardManifestCoreTargetIntegrity(manifest, [node('dlc:daoyuan.pool', { [componentIds.workshop]: '^5.2.0' })]),
      /Unknown dependency target dlc:daoyuan\.workshop_character_pool/u,
    );
    rejects(
      () => validateCardManifestCoreTargetIntegrity(manifest, [node('dlc:daoyuan.a', { 'daoyuan.core': '^5.2.0' }, { 'dlc:daoyuan.b': '*' })]),
      /Unknown conflict target dlc:daoyuan\.b/u,
    );
    const cycle = [
      node('dlc:daoyuan.a', { 'daoyuan.core': '^5.2.0', 'dlc:daoyuan.b': '^1.0.0' }),
      node('dlc:daoyuan.b', { 'dlc:daoyuan.a': '^1.0.0' }),
    ];
    expect(() => validateCardManifestCoreTargetIntegrity(manifest, cycle)).not.toThrow();
    rejects(() => validateCardManifestCoreIntegrity(manifest, cycle), /Resolver dependency cycle/u);
  });
});

describe('CardManifest exact names', () => {
  it('indexes shipped v1 and single-core manifests together', () => {
    const current = { ...singleCore(), coreVersion: '5.3.0', source: { ...shippedV1.source, formalName: '《道渊》v5.3', catalogVersion: 'v53' } };
    const index = createCardManifestExactNameIndex([shippedV1, current]);
    expect(index.find('《道渊》v5.2')).toEqual({ coreVersion: '5.2.0', kind: 'formal', name: '《道渊》v5.2' });
    expect(index.find('《道渊》v5.3')).toEqual({ coreVersion: '5.3.0', kind: 'formal', name: '《道渊》v5.3' });
    rejects(() => createCardManifestExactNameIndex([shippedV1, normalizeCardManifest(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE)]), /Duplicate CardManifest core version/u);
  });
});
