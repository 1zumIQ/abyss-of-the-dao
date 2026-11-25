import { describe, expect, it, vi } from 'vitest';

import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import {
  projectWorkshopTavernRegexObservableV1,
  projectWorkshopTavernWorldbookObservableV1,
  workshopTavernObservableHashPayloadV1,
} from '@daoyuan/domain/tavern';
import {
  workshopCharacterPoolFindRegex,
  workshopCharacterPoolReplaceString,
  workshopCharacterPoolSupersededReplaceStrings,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';
import {
  canonicalizeJson,
} from '@daoyuan/schema/canonical-json';
import {
  type CardManifestDataV1,
  cardManifestDataSchemaV1,
} from '@daoyuan/domain/card-manifest';
import {
  encodeRegistryCanonicalJson,
  registryIndexWireSchemaV1,
  registryIndexWireSchemaV5,
  compactRegistryCardManifest,
  verifyRegistryIndexCanonicalBytes,
} from '@daoyuan/domain/registry/snapshot';

import {
  LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
  decodeLocalSnapshotBytes,
} from './local-snapshot';
import {
  bindLocalSnapshotToCardManifest,
  prepareLocalCardManifestCatalogV1,
} from './card-manifest-binding';
import { createLocalSnapshotFromWorkshopTavern } from './tavern-local-snapshot';

const encoder = new TextEncoder();
const regexId = '01890d57-02d8-4cc1-98a1-123456789abc';
const worldbookHash = 'sha256:23be90b81f53a40e9e604a42ad70bb0bed647bd2e864dd6abfffa9142350d5e5';
const regexHash = 'sha256:e271e5de7dcde5af5b06c32aab2bb82725777cda8f69e59f2e61ece2f7ad6ae6';
const publishedWorldbookText = 'Café\n  第二行';

function encode(value: unknown): Uint8Array {
  return encoder.encode(JSON.stringify(value));
}

async function observableHash(value: Parameters<
  typeof workshopTavernObservableHashPayloadV1
>[0]): Promise<string> {
  const bytes = encoder.encode(canonicalizeJson(
    workshopTavernObservableHashPayloadV1(value),
  ));
  const digest = await nativeSubtleForTest().digest('SHA-256', bytes);
  return `sha256:${Array.from(new Uint8Array(digest), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('')}`;
}

function createManifest(options: Readonly<{
  coreVersion?: '5.1.0' | '5.2.0';
  catalogVersion?: 'v51' | 'v52';
  formalName?: string;
}> = {}) {
  const coreVersion = options.coreVersion ?? '5.2.0';
  return {
    coreVersion,
    source: {
      catalogVersion: options.catalogVersion ?? 'v52',
      formalName: options.formalName ?? 'Café Card',
      aliases: ['DaoYuan Card'],
      contentHash: `sha256:${'a'.repeat(64)}`,
    },
    components: [{
      id: 'daoyuan.core',
      displayName: 'DaoYuan core',
      description: '',
      required: true,
      memberEntryIds: [
        'daoyuan.worldbook.core_lore',
        'daoyuan.regex.core_filter',
      ],
      dependencies: {},
      conflicts: {},
    }],
    entries: [{
      entryId: 'daoyuan.worldbook.core_lore',
      kind: 'worldbook',
      provenance: 'source-backed',
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'worldbook',
        sourceId: 7,
        sourceName: 'Core Lore',
        contentHash: worldbookHash,
      },
    }, {
      entryId: 'daoyuan.regex.core_filter',
      kind: 'regex',
      provenance: 'source-backed',
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'regex',
        sourceId: regexId,
        sourceName: 'Core Regex',
        contentHash: regexHash,
      },
      tavernRegex: {
        id: regexId,
        scriptName: 'Core Regex',
        enabled: true,
        findRegex: 'official',
        replaceString: '',
        trimStrings: [],
        source: {
          userInput: true,
          aiOutput: false,
          slashCommand: false,
          worldInfo: false,
          reasoning: false,
        },
        destination: { display: true, prompt: true },
        runOnEdit: false,
        minDepth: null,
        maxDepth: null,
      },
    }],
  };
}

function createCard(options: Readonly<{
  cardName?: string;
  worldbooks?: readonly unknown[];
  regexes?: readonly unknown[];
}> = {}) {
  return {
    data: {
      name: options.cardName ?? 'Café Card',
      privateCardField: 'PRIVATE_CARD_VALUE',
      character_book: {
        entries: options.worldbooks ?? [{
          content: 'official',
          enabled: true,
          comment: 'Core Lore',
          id: 7,
        }],
      },
      extensions: {
        regex_scripts: options.regexes ?? [{
          findRegex: 'official',
          disabled: false,
          scriptName: 'Core Regex',
          id: regexId,
        }],
      },
    },
  };
}

async function bind(
  card: ReturnType<typeof createCard>,
  manifests: readonly unknown[] = [createManifest()],
) {
  const { catalog } = await prepareCatalog(manifests);
  return bindLocalSnapshotToCardManifest(
    decodeLocalSnapshotBytes(encode(card)),
    catalog,
  );
}

async function prepareCatalog(
  manifests: readonly unknown[] = [createManifest()],
) {
  const wire = registryIndexWireSchemaV1.parse({
    schemaVersion: 1,
    cardManifests: manifests,
    packages: [],
  });
  const encoded = encodeRegistryCanonicalJson(registryIndexWireSchemaV1, wire);
  const pinnedIndex = await verifyRegistryIndexCanonicalBytes(encoded.bytes);
  return Object.freeze({
    pinnedIndex,
    catalog: prepareLocalCardManifestCatalogV1(pinnedIndex),
  });
}

function createTavernSnapshotFixture(options: Readonly<{
  primaryName?: string;
  content?: string;
  recursionDelayUntil?: number | null;
  managedWorldbooks?: readonly Readonly<{
    sourceId: string;
    entry: unknown;
  }>[];
}> = {}) {
  const worldbook = {
    uid: 7,
    name: options.primaryName ?? 'Core Lore',
    enabled: false,
    strategy: {
      type: 'selective' as const,
      keys: [],
      keysSecondary: { logic: 'and_any' as const, keys: [] },
      scanDepth: 'same_as_global' as const,
    },
    position: {
      type: 'at_depth' as const,
      role: 'system' as const,
      depth: 4,
      order: 100,
    },
    content: options.content ?? 'official',
    probability: 100,
    recursion: {
      preventIncoming: false,
      preventOutgoing: false,
      delayUntil: options.recursionDelayUntil ?? null,
    },
    effect: { sticky: null, cooldown: null, delay: null },
  };
  const regex = {
    id: regexId,
    scriptName: 'Core Regex',
    enabled: true,
    findRegex: 'official',
    replaceString: '',
    trimStrings: [],
    source: {
      userInput: true,
      aiOutput: false,
      slashCommand: false,
      worldInfo: false,
      reasoning: false,
    },
    destination: { display: true, prompt: true },
    runOnEdit: false,
    minDepth: null,
    maxDepth: null,
  };
  const snapshot = createLocalSnapshotFromWorkshopTavern({
    snapshotId: 'snapshot_0123456789',
    cardName: 'Café Card',
    installation: null,
    componentSelection: null,
    worldbookEntries: [{
      sourceId: 'worldbook_0123456789',
      source: 'primary' as const,
      managed: null,
      entry: worldbook,
    }, ...(options.managedWorldbooks ?? []).map(({ sourceId, entry }) => ({
      sourceId,
      source: 'managed-additional' as const,
      managed: null,
      entry,
    }))],
    regexes: [{
      sourceId: 'regex_0123456789',
      managed: null,
      regex,
    }],
    externalRegexes: [],
    coverage: {
      primaryWorldbook: true,
      managedWorldbooks: true,
      characterRegexes: true,
      globalRegexes: true,
      presetRegexes: true,
      runtime: true,
      extensions: true,
      regexExecution: true,
    },
    environment: {
      runtime: {
        sillyTavernVersion: '1.18.0',
        tavernHelperVersion: '4.8.19',
      },
      regexExecution: {
        extensionEnabled: true,
        characterAllowed: true,
        activePreset: null,
      },
      extensions: [],
    },
    diagnostics: [],
  });
  return { worldbook, regex, snapshot };
}

async function bindTavernSnapshotFixture(
  fixture: ReturnType<typeof createTavernSnapshotFixture>,
  publishedWorldbook = fixture.worldbook,
) {
  const manifest = createManifest();
  const manifestWithObservableHashes = {
    ...manifest,
    entries: await Promise.all(manifest.entries.map(async (entry) => ({
      ...entry,
      sourceBinding: {
        ...entry.sourceBinding,
        tavernObservableHash: await observableHash(
          entry.kind === 'worldbook'
            ? projectWorkshopTavernWorldbookObservableV1(publishedWorldbook)
            : projectWorkshopTavernRegexObservableV1(fixture.regex),
        ),
      },
    }))),
  };
  const wire = registryIndexWireSchemaV1.parse({
    schemaVersion: 1,
    cardManifests: [manifestWithObservableHashes],
    packages: [],
  });
  const encodedIndex = encodeRegistryCanonicalJson(
    registryIndexWireSchemaV1,
    wire,
  );
  const pinnedIndex = await verifyRegistryIndexCanonicalBytes(encodedIndex.bytes);
  return bindLocalSnapshotToCardManifest(
    fixture.snapshot,
    prepareLocalCardManifestCatalogV1(pinnedIndex),
  );
}

function poolRegex(index: number, replaceString: string, enabled = false) {
  return {
    id: `01890d57-02d8-4cc1-98a1-${String(index + 1).padStart(12, '0')}`,
    scriptName: `Random pool ${index + 1}`,
    enabled,
    findRegex: `RANDOM_POOL_${index + 1}`,
    replaceString,
    trimStrings: [],
    source: {
      userInput: true,
      aiOutput: false,
      slashCommand: false,
      worldInfo: false,
      reasoning: false,
    },
    destination: { display: false, prompt: true },
    runOnEdit: false,
    minDepth: null,
    maxDepth: null,
  };
}

async function bindImplementationGroup(
  mode:
    | 'source'
    | 'generated'
    | 'superseded-generated'
    | 'outdated'
    | 'outdated-edited'
    | 'outdated-upgraded'
    | 'mixed'
    | 'custom'
    | 'custom-generated'
    | 'missing'
    | 'duplicate',
  structure: 'canonical' | 'alternate' | 'ninth' | 'wrong-owner' | 'wrong-components'
    = 'canonical',
) {
  const reviewed = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
  const sourceEntries = await Promise.all(Array.from({ length: 8 }, async (_, index) => {
    const tavernRegex = poolRegex(index, `legacy-${index}`);
    return {
      entryId: reviewed.members[index]!.sourceEntryId,
      kind: 'regex' as const,
      provenance: 'source-backed' as const,
      defaultEnabled: false,
      sourceBinding: {
        sourceType: 'regex' as const,
        sourceId: tavernRegex.id,
        sourceName: tavernRegex.scriptName,
        contentHash: `sha256:${String(index + 1).repeat(64).slice(0, 64)}`,
        tavernObservableHash: await observableHash(
          projectWorkshopTavernRegexObservableV1(tavernRegex),
        ),
      },
      tavernRegex,
    };
  }));
  // The current reviewed generated form, as the Manifest build writes it.
  const reviewedGenerated = mode === 'outdated'
    || mode === 'outdated-edited'
    || mode === 'outdated-upgraded';
  const generatedEntries = sourceEntries.map((source, index) => ({
    entryId: reviewed.members[index]!.generatedEntryId,
    kind: 'regex' as const,
    provenance: 'build-generated' as const,
    defaultEnabled: false,
    derivedFromEntryId: source.entryId,
    tavernRegex: reviewedGenerated
      ? {
          ...source.tavernRegex,
          findRegex: workshopCharacterPoolFindRegex(reviewed.members[index]!.slot),
          replaceString: workshopCharacterPoolReplaceString('5.2.0', index),
        }
      : poolRegex(index, `workshop-${index}`),
  }));
  let manifest: CardManifestDataV1 = {
    coreVersion: '5.2.0',
    source: {
      catalogVersion: 'v52',
      formalName: 'Pool fixture',
      aliases: [],
      contentHash: `sha256:${'a'.repeat(64)}`,
    },
    components: [{
      id: 'daoyuan.core',
      displayName: 'Core',
      description: '',
      required: true,
      memberEntryIds: [],
      dependencies: {},
      conflicts: {},
    }, {
      id: reviewed.componentIds.legacy,
      displayName: 'Legacy pool',
      description: '',
      required: false,
      memberEntryIds: sourceEntries.map(({ entryId }) => entryId),
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: { [reviewed.componentIds.workshop]: '^5.2.0' },
    }, {
      id: reviewed.componentIds.workshop,
      displayName: 'Workshop pool',
      description: '',
      required: false,
      memberEntryIds: generatedEntries.map(({ entryId }) => entryId),
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: { [reviewed.componentIds.legacy]: '^5.2.0' },
    }],
    entries: [...sourceEntries, ...generatedEntries],
  };
  if (structure === 'alternate') {
    const alternateSources = sourceEntries.map((entry, index) => ({
      ...entry,
      entryId: `daoyuan.regex.alternate_pool_${index + 1}`,
    }));
    const alternateGenerated = generatedEntries.map((entry, index) => ({
      ...entry,
      entryId: `daoyuan.regex.alternate_pool_${index + 1}.workshop`,
      derivedFromEntryId: alternateSources[index]!.entryId,
    }));
    manifest = {
      ...manifest,
      components: manifest.components.map((component) => component.id
        === reviewed.componentIds.legacy
        ? { ...component, memberEntryIds: alternateSources.map(({ entryId }) => entryId) }
        : component.id === reviewed.componentIds.workshop
          ? {
              ...component,
              memberEntryIds: alternateGenerated.map(({ entryId }) => entryId),
            }
          : component),
      entries: [...alternateSources, ...alternateGenerated],
    };
  }
  if (structure === 'ninth') {
    const ninthRegex = poolRegex(8, 'legacy-extra');
    const ninthSource = {
      ...sourceEntries[0]!,
      entryId: 'daoyuan.regex.character_pool_extra',
      sourceBinding: {
        ...sourceEntries[0]!.sourceBinding,
        sourceId: ninthRegex.id,
        sourceName: ninthRegex.scriptName,
      },
      tavernRegex: ninthRegex,
    };
    const ninthGenerated = {
      ...generatedEntries[0]!,
      entryId: 'daoyuan.regex.character_pool_extra.workshop',
      derivedFromEntryId: ninthSource.entryId,
      tavernRegex: poolRegex(8, 'workshop-extra'),
    };
    manifest = {
      ...manifest,
      components: manifest.components.map((component) => component.id
        === reviewed.componentIds.legacy
        ? {
            ...component,
            memberEntryIds: [...component.memberEntryIds, ninthSource.entryId],
          }
        : component.id === reviewed.componentIds.workshop
          ? {
              ...component,
              memberEntryIds: [...component.memberEntryIds, ninthGenerated.entryId],
            }
          : component),
      entries: [...manifest.entries, ninthSource, ninthGenerated],
    };
  }
  if (structure === 'wrong-owner') {
    manifest = {
      ...manifest,
      components: manifest.components.map((component) => component.id
        === reviewed.componentIds.legacy
        ? { ...component, memberEntryIds: generatedEntries.map(({ entryId }) => entryId) }
        : component.id === reviewed.componentIds.workshop
          ? { ...component, memberEntryIds: sourceEntries.map(({ entryId }) => entryId) }
          : component),
    };
  }
  if (structure === 'wrong-components') {
    manifest = {
      ...manifest,
      components: manifest.components.map((component) => component.id
        === reviewed.componentIds.legacy
        ? { ...component, id: 'daoyuan.regex.alternate_legacy' }
        : component.id === reviewed.componentIds.workshop
          ? { ...component, id: 'daoyuan.regex.alternate_workshop' }
          : component),
    };
  }
  const regexes = sourceEntries.map((source, index) => ({
    sourceId: `regex-source-${index + 1}`,
    managed: null,
    regex: mode === 'source'
      ? source.tavernRegex
      : mode === 'generated' || mode === 'outdated-upgraded'
        ? generatedEntries[index]!.tavernRegex
        : mode === 'superseded-generated' || mode === 'outdated' || mode === 'outdated-edited'
          ? {
            ...source.tavernRegex,
            // A user edit elsewhere keeps the earlier replacement.
            ...(mode === 'outdated-edited' && index === 0 ? { trimStrings: ['edited'] } : {}),
            replaceString: workshopCharacterPoolSupersededReplaceStrings(
              manifest.coreVersion,
              index,
            )[0]!,
          }
        : mode === 'custom-generated'
          ? index === 0
            ? { ...generatedEntries[index]!.tavernRegex, replaceString: 'custom-0' }
            : generatedEntries[index]!.tavernRegex
        : mode === 'mixed'
          ? index % 2 === 0
            ? source.tavernRegex
            : generatedEntries[index]!.tavernRegex
          : index === 0
            ? { ...source.tavernRegex, replaceString: 'custom-0' }
            : source.tavernRegex,
  }));
  if (mode === 'missing') regexes.pop();
  if (mode === 'duplicate') {
    regexes.push({
      sourceId: 'regex-source-duplicate',
      managed: null,
      regex: sourceEntries[0]!.tavernRegex,
    });
  }
  const snapshot = createLocalSnapshotFromWorkshopTavern({
    snapshotId: 'snapshot_pool_fixture',
    cardName: 'Pool fixture',
    installation: null,
    componentSelection: null,
    worldbookEntries: [],
    regexes,
    externalRegexes: [],
    coverage: {
      primaryWorldbook: true,
      managedWorldbooks: true,
      characterRegexes: true,
      globalRegexes: true,
      presetRegexes: true,
      runtime: true,
      extensions: true,
      regexExecution: true,
    },
    environment: {
      runtime: {
        sillyTavernVersion: '1.18.0',
        tavernHelperVersion: '4.8.19',
      },
      regexExecution: {
        extensionEnabled: true,
        characterAllowed: true,
        activePreset: null,
      },
      extensions: [],
    },
    diagnostics: [],
  });
  const wire = registryIndexWireSchemaV1.parse({
    schemaVersion: 1,
    cardManifests: [manifest],
    packages: [],
  });
  const encodedIndex = encodeRegistryCanonicalJson(registryIndexWireSchemaV1, wire);
  const pinnedIndex = await verifyRegistryIndexCanonicalBytes(encodedIndex.bytes);
  return bindLocalSnapshotToCardManifest(
    snapshot,
    prepareLocalCardManifestCatalogV1(pinnedIndex),
  );
}

describe('V1 exact local CardManifest binding', () => {
  it('pins the shipped V1 Tavern observable hash domain', async () => {
    const fixture = createTavernSnapshotFixture();

    expect({
      worldbook: await observableHash(
        projectWorkshopTavernWorldbookObservableV1(fixture.worldbook),
      ),
      regex: await observableHash(
        projectWorkshopTavernRegexObservableV1(fixture.regex),
      ),
    }).toEqual({
      worldbook: 'sha256:d9f1ba9293503da8771d2767f007089c966fa7a52f4651f270544447ab594bf6',
      regex: 'sha256:379ce8e08fe70965cd046ef928fdc782beac50fcd0decbb066a8f9406b0bf166',
    });
  });

  it('prepares immutable Registry name and Manifest hash facts once', async () => {
    const { catalog, pinnedIndex } = await prepareCatalog();
    expect(Object.isFrozen(catalog)).toBe(true);

    const formalMatch = catalog.findName('Café Card');
    expect(formalMatch).toBe(catalog.findName('Café Card'));
    expect(formalMatch).toMatchObject({
      coreVersion: '5.2.0',
      kind: 'formal',
    });
    expect(catalog.findName('DaoYuan Card')).toMatchObject({
      coreVersion: '5.2.0',
      kind: 'alias',
    });
    expect(catalog.findName('Café Card ')).toBeUndefined();

    const preparedManifest = catalog.getManifest('5.2.0');
    if (!preparedManifest) throw new TypeError('Expected prepared CardManifest');
    expect(preparedManifest).toBe(catalog.getManifest('5.2.0'));
    expect(Object.isFrozen(preparedManifest)).toBe(true);
    expect(preparedManifest.manifest).toBe(pinnedIndex.current.cardManifests[0]);
    expect(catalog.getManifest('5.3.0')).toBeUndefined();
    const firstHash = preparedManifest.loadCardManifestHash();
    expect(firstHash).toBe(preparedManifest.loadCardManifestHash());

    const nextSessionCatalog = prepareLocalCardManifestCatalogV1(pinnedIndex);
    const nextSessionManifest = nextSessionCatalog.getManifest('5.2.0');
    if (!nextSessionManifest) throw new TypeError('Expected prepared CardManifest');
    expect(nextSessionCatalog).not.toBe(catalog);
    expect(nextSessionManifest).not.toBe(preparedManifest);
    const nextSessionHash = nextSessionManifest.loadCardManifestHash();
    expect(nextSessionHash).not.toBe(firstHash);
    await expect(Promise.all([firstHash, nextSessionHash])).resolves.toEqual([
      expect.stringMatching(/^sha256:[0-9a-f]{64}$/u),
      expect.stringMatching(/^sha256:[0-9a-f]{64}$/u),
    ]);
  });

  it('reuses Registry facts while binding each snapshot independently', async () => {
    const { catalog } = await prepareCatalog();

    const formal = await bindLocalSnapshotToCardManifest(
      decodeLocalSnapshotBytes(encode(createCard())),
      catalog,
    );
    const aliasWithModifiedWorldbook = await bindLocalSnapshotToCardManifest(
      decodeLocalSnapshotBytes(encode(createCard({
        cardName: 'DaoYuan Card',
        worldbooks: [{
          content: 'locally modified',
          enabled: false,
          comment: 'Core Lore',
          id: 7,
        }],
      }))),
      catalog,
    );

    expect(formal).toMatchObject({
      status: 'exact',
      matchedNameKind: 'formal',
      entries: [
        { entryId: 'daoyuan.worldbook.core_lore', status: 'exact', enabled: true },
        { entryId: 'daoyuan.regex.core_filter', status: 'exact', enabled: true },
      ],
    });
    expect(aliasWithModifiedWorldbook).toMatchObject({
      status: 'exact',
      cardManifestHash: formal.cardManifestHash,
      matchedNameKind: 'alias',
      entries: [
        { entryId: 'daoyuan.worldbook.core_lore', status: 'modified', enabled: false },
        { entryId: 'daoyuan.regex.core_filter', status: 'exact', enabled: true },
      ],
    });
    expect(aliasWithModifiedWorldbook.manifest).toBe(formal.manifest);
  });

  it.each([
    ['source', 'daoyuan.regex.legacy_character_injection'],
    ['generated', 'daoyuan.regex.workshop_character_injection'],
  ] as const)(
    'recognizes the complete %s implementation independently of disabled switches',
    async (mode, componentId) => {
      const result = await bindImplementationGroup(mode);

      expect(result.regexImplementationGroups).toMatchObject([{
        observation: { kind: 'reviewed', componentId },
        members: Array.from({ length: 8 }, () => ({ enabled: false })),
      }]);
      const selectedEntryIds = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(
        (member) => mode === 'source' ? member.sourceEntryId : member.generatedEntryId,
      );
      expect(result.entries).toHaveLength(8);
      expect(result.entries.map(({ entryId }) => entryId))
        .toEqual(expect.arrayContaining(selectedEntryIds));
      expect(result.entries.every(({ status }) => status === 'exact')).toBe(true);
    },
  );

  it('keeps recognizing a Workshop implementation installed before its replacement was revised', async () => {
    const result = await bindImplementationGroup('superseded-generated');

    expect(result.regexImplementationGroups).toMatchObject([{
      observation: {
        kind: 'reviewed',
        componentId: 'daoyuan.regex.workshop_character_injection',
      },
      members: Array.from({ length: 8 }, () => ({ contentMatch: 'generated' })),
    }]);
    expect(result.entries).toHaveLength(8);
    expect(result.entries.every(({ status, implementation }) => (
      status === 'exact' && implementation?.role === 'generated'
    ))).toBe(true);
  });

  it('classifies an earlier reviewed Workshop body as outdated, not modified', async () => {
    const result = await bindImplementationGroup('outdated');

    expect(result.regexImplementationGroups).toMatchObject([{
      observation: {
        kind: 'reviewed',
        componentId: 'daoyuan.regex.workshop_character_injection',
      },
      members: Array.from({ length: 8 }, () => ({ contentMatch: 'superseded' })),
    }]);
    expect(result.entries).toHaveLength(8);
    expect(result.entries.every(({ status, implementation, diagnostics }) => (
      status === 'outdated'
      && implementation?.role === 'generated'
      && diagnostics.length === 0
    ))).toBe(true);
  });

  it('classifies an upgraded Workshop body as the current reviewed form', async () => {
    const result = await bindImplementationGroup('outdated-upgraded');

    expect(result.regexImplementationGroups).toMatchObject([{
      observation: {
        kind: 'reviewed',
        componentId: 'daoyuan.regex.workshop_character_injection',
      },
      members: Array.from({ length: 8 }, () => ({ contentMatch: 'generated' })),
    }]);
    expect(result.entries.every(({ status }) => status === 'exact')).toBe(true);
  });

  it('keeps a user edit next to the earlier replacement modified', async () => {
    const result = await bindImplementationGroup('outdated-edited');

    expect(result.regexImplementationGroups).toMatchObject([{
      observation: {
        kind: 'custom',
        componentId: 'daoyuan.regex.workshop_character_injection',
      },
    }]);
    expect(result.regexImplementationGroups[0]!.members.map(({ contentMatch }) => (
      contentMatch
    ))).toEqual(['modified', ...Array.from({ length: 7 }, () => 'superseded')]);
    const editedEntryId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0].generatedEntryId;
    const edited = result.entries.find(({ entryId }) => entryId === editedEntryId);
    expect(edited).toMatchObject({
      status: 'modified',
      diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED' }],
    });
    expect(result.entries.filter(({ entryId }) => entryId !== editedEntryId)
      .map(({ status }) => status))
      .toEqual(Array.from({ length: 7 }, () => 'outdated'));
  });

  it.each([
    ['custom', 7, 1, 'daoyuan.regex.legacy_character_injection'],
    ['mixed', 4, 4, 'daoyuan.regex.legacy_character_injection'],
  ] as const)(
    'keeps one inferred carrier for an addressable %s implementation',
    async (mode, exactCount, modifiedCount, componentId) => {
      const result = await bindImplementationGroup(mode);

      expect(result.regexImplementationGroups).toMatchObject([{
        observation: { kind: 'custom', componentId },
      }]);
      expect(result.entries).toHaveLength(8);
      expect(result.entries.filter(({ status }) => status === 'exact'))
        .toHaveLength(exactCount);
      expect(result.entries.filter(({ status }) => status === 'modified'))
        .toHaveLength(modifiedCount);
      expect(result.entries.filter(({ diagnostics }) => diagnostics.some(
        ({ code }) => code === 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED',
      ))).toHaveLength(modifiedCount);
      expect(result.entries.every(({ implementation }) => (
        implementation?.role === 'source'
      ))).toBe(true);
      expect(result.diagnostics).toEqual([]);
    },
  );

  it('retains Workshop identity when one member is locally modified', async () => {
    const result = await bindImplementationGroup('custom-generated');
    const componentId = 'daoyuan.regex.workshop_character_injection';

    expect(result.regexImplementationGroups).toMatchObject([{
      observation: { kind: 'custom', componentId },
    }]);
    expect(result.entries).toHaveLength(8);
    expect(result.entries.filter(({ status }) => status === 'exact')).toHaveLength(7);
    expect(result.entries.filter(({ status }) => status === 'modified')).toHaveLength(1);
    expect(result.entries.filter(({ diagnostics }) => diagnostics.some(
      ({ code }) => code === 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED',
    ))).toHaveLength(1);
    expect(result.entries.every(({ implementation }) => (
      implementation?.role === 'generated'
    ))).toBe(true);
  });

  it('blocks a missing implementation member and refuses replacement', async () => {
    const result = await bindImplementationGroup('missing');

    expect(result.regexImplementationGroups).toMatchObject([{
      observation: { kind: 'unavailable' },
    }]);
    const failedEntry = result.entries.find((entry) => entry.status === 'unmatched');
    expect(failedEntry).toMatchObject({
      status: 'unmatched', sourceIndex: null, enabled: null,
      diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED' }],
    });
    expect(failedEntry?.diagnostics[0]?.locatorEvidence?.candidates).toHaveLength(0);
  });

  it('blocks duplicate physical locators and refuses replacement', async () => {
    const result = await bindImplementationGroup('duplicate');

    expect(result.regexImplementationGroups).toMatchObject([{
      observation: { kind: 'unavailable' },
    }]);
    const failedEntry = result.entries.find((entry) => entry.status === 'ambiguous');
    expect(failedEntry).toMatchObject({
      status: 'ambiguous', sourceIndex: null, enabled: null,
      diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS' }],
    });
    expect(failedEntry?.diagnostics[0]?.locatorEvidence?.candidates).toHaveLength(2);
  });

  it.each([
    'alternate',
    'ninth',
    'wrong-owner',
  ] as const)(
    'blocks the non-reviewed %s implementation structure',
    async (structure) => {
      const result = await bindImplementationGroup('source', structure);

      expect(result.regexImplementationGroups).toMatchObject([{
        sourceComponentId:
          WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy,
        generatedComponentId:
          WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop,
        observation: { kind: 'unavailable' },
      }]);
      expect(result.diagnostics).toEqual([]);
    },
  );

  it('rejects reviewed relations owned by non-canonical components', async () => {
    await expect(bindImplementationGroup('source', 'wrong-components'))
      .rejects.toThrow();
  });

  it('binds matched source entries to the same identities without native SubtleCrypto', async () => {
    const native = await bind(createCard());
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    await expect(bind(createCard())).resolves.toEqual(native);
    vi.unstubAllGlobals();
  });

  it('binds a formal name and hashes complete raw source records with JCS/WebCrypto', async () => {
    const result = await bind(createCard());

    expect(result).toMatchObject({
      status: 'exact',
      coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
      coreVersion: '5.2.0',
      cardManifestHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/u),
      matchedNameKind: 'formal',
      entries: [{
        entryId: 'daoyuan.worldbook.core_lore',
        kind: 'worldbook',
        status: 'exact',
        sourceIndex: 0,
        enabled: true,
        diagnostics: [],
      }, {
        entryId: 'daoyuan.regex.core_filter',
        kind: 'regex',
        status: 'exact',
        sourceIndex: 0,
        enabled: true,
        diagnostics: [],
      }],
      diagnostics: [],
    });
    expect(result.manifest?.source.formalName).toBe('Café Card');
  });

  it('binds Tavern snapshots by observable behavior without reverse V1 reconstruction', async () => {
    const result = await bindTavernSnapshotFixture(createTavernSnapshotFixture());

    expect(result.entries).toMatchObject([
      { status: 'exact', enabled: false },
      { status: 'exact', enabled: true },
    ]);
  });

  it.each([
    ['Café\r\n  第二行', 'exact'],
    ['Café\r  第二行', 'exact'],
    ['Cafe\u0301\n  第二行', 'exact'],
    ['Café\r\n第二行', 'modified'],
  ] as const)('binds Tavern Worldbook text %j as %s', async (content, status) => {
    const fixture = createTavernSnapshotFixture({ content });
    const result = await bindTavernSnapshotFixture(fixture, {
      ...fixture.worldbook,
      content: publishedWorldbookText,
    });

    expect(result.entries.find(({ kind }) => kind === 'worldbook')?.status).toBe(status);
  });

  it.each([
    // The snapshot represents a first-level delay as 1.
    [1, publishedWorldbookText, 'exact', []],
    // Tavern Helper's read/write conversion turns boolean true into no delay.
    [null, publishedWorldbookText, 'modified', ['CARD_MANIFEST_ENTRY_RECURSION_DELAY_CLEARED']],
    [2, 'Café\r\n  第二行', 'modified', ['CARD_MANIFEST_ENTRY_CONTENT_MODIFIED']],
    [null, 'edited', 'modified', ['CARD_MANIFEST_ENTRY_CONTENT_MODIFIED']],
  ] as const)('binds observed recursion delay %j with %j text to a built-in delay of 1 as %s', async (
    recursionDelayUntil,
    content,
    status,
    codes,
  ) => {
    const fixture = createTavernSnapshotFixture({ recursionDelayUntil, content });
    const result = await bindTavernSnapshotFixture(fixture, {
      ...fixture.worldbook,
      content: publishedWorldbookText,
      recursion: { ...fixture.worldbook.recursion, delayUntil: 1 },
    });

    expect(result.entries[0]).toMatchObject({ status, sourceIndex: 0 });
    expect(result.entries[0]?.diagnostics.map(({ code }) => code)).toEqual(codes);
  });

  it('does not attribute a cleared delay to Tavern Helper when the built-in had none', async () => {
    const fixture = createTavernSnapshotFixture({ content: 'edited' });
    const result = await bindTavernSnapshotFixture(fixture, {
      ...fixture.worldbook,
      content: publishedWorldbookText,
    });

    expect(result.entries[0]?.diagnostics.map(({ code }) => code))
      .toEqual(['CARD_MANIFEST_ENTRY_CONTENT_MODIFIED']);
  });

  it.each(['\n', '\r\n'])('binds annotated titles through both inputs with %j line endings', async (newline) => {
    const name = `Core Lore${newline}${newline}Additional information`;
    const card = createCard({
      worldbooks: [{ id: 7, comment: name, enabled: true, content: 'official' }],
    });
    const fileSnapshot = decodeLocalSnapshotBytes(encode(card));
    const { catalog } = await prepareCatalog();
    const file = await bindLocalSnapshotToCardManifest(fileSnapshot, catalog);
    const fixture = createTavernSnapshotFixture({ primaryName: name });
    const tavern = await bindTavernSnapshotFixture(fixture);

    expect(file.entries[0]).toMatchObject({ status: 'modified', sourceIndex: 0 });
    expect(tavern.entries[0]).toMatchObject({ status: 'exact', sourceIndex: 0 });
    expect(fileSnapshot.projection.worldbooks[0]?.locator?.sourceName).toBe(name);
    expect(fixture.snapshot.projection.worldbooks[0]?.locator?.sourceName).toBe(name);
  });

  it.each([
    ' Core Lore', 'Core Lore ', 'core lore', 'Core Lore (edited)',
    '[tag] Core Lore', '\nCore Lore', 'Other\nCore Lore', 'Core Lore\rnotes',
  ])('keeps a unique UID addressable after renaming to %j', async (comment) => {
    const result = await bind(createCard({
      worldbooks: [{ id: 7, comment, enabled: true, content: 'official' }],
    }));
    expect(result.entries[0]).toMatchObject({ status: 'modified', sourceIndex: 0 });
  });

  it('uses the same worldbook rule for built-in characters', async () => {
    const manifest = createManifest();
    const characterId = 'daoyuan.character.core_lore';
    const result = await bind(createCard({
      worldbooks: [{ id: 7, comment: 'Core Lore\nnotes', enabled: true, content: 'official' }],
    }), [{
      ...manifest,
      components: manifest.components.map((component) => ({
        ...component,
        memberEntryIds: [characterId, 'daoyuan.regex.core_filter'],
      })),
      entries: [{ ...manifest.entries[0], kind: 'character', entryId: characterId }, manifest.entries[1]],
    }]);
    expect(result.entries[0]).toMatchObject({ kind: 'character', status: 'modified', sourceIndex: 0 });
  });

  it('keeps a renamed Regex addressable by its unique UUID', async () => {
    const result = await bind(createCard({
      regexes: [{ id: regexId, scriptName: 'Core Regex\nnotes', disabled: false, findRegex: 'official' }],
    }));
    expect(result.entries[1]).toMatchObject({ status: 'modified', sourceIndex: 0 });
  });

  it('ignores other UIDs when locating a worldbook entry', async () => {
    const result = await bind(createCard({ worldbooks: [
      { id: 7, comment: 'Core Lore\nnotes', enabled: true, content: 'official' },
      { id: 8, comment: 'Core Lore', enabled: true, content: 'copy' },
      { id: 9, comment: 'Core Lore\nother notes', enabled: true, content: 'copy' },
    ] }));
    expect(result.entries[0]).toMatchObject({ status: 'modified', sourceIndex: 0 });
  });

  it('reports a missing UID even when another entry has the expected name', async () => {
    const result = await bind(createCard({
      worldbooks: [{ id: 8, comment: 'Core Lore', enabled: true, content: 'copy' }],
    }));
    expect(result.entries[0]).toMatchObject({
      status: 'unmatched', sourceIndex: null,
      diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED', locatorEvidence: { candidates: [] } }],
    });
  });

  it('keeps managed Worldbook locators out of built-in card binding', async () => {
    const managedEntry = {
      ...createTavernSnapshotFixture().worldbook,
      name: 'Installed package entry',
      content: 'managed package body',
    };
    const fixture = createTavernSnapshotFixture({
      managedWorldbooks: [{
        sourceId: 'managed_worldbook_0123456789',
        entry: managedEntry,
      }],
    });
    const result = await bindTavernSnapshotFixture(fixture);

    expect(result.entries[0]).toMatchObject({
      entryId: 'daoyuan.worldbook.core_lore',
      status: 'exact',
      sourceIndex: 0,
      enabled: false,
    });
  });

  it('does not misreport old Registry entries without Tavern hashes as modified', async () => {
    const { snapshot } = createTavernSnapshotFixture();
    const wire = registryIndexWireSchemaV1.parse({
      schemaVersion: 1,
      cardManifests: [createManifest()],
      packages: [],
    });
    const encodedIndex = encodeRegistryCanonicalJson(
      registryIndexWireSchemaV1,
      wire,
    );
    const pinnedIndex = await verifyRegistryIndexCanonicalBytes(encodedIndex.bytes);

    const result = await bindLocalSnapshotToCardManifest(
      snapshot,
      prepareLocalCardManifestCatalogV1(pinnedIndex),
    );

    expect(result.entries).toMatchObject([
      {
        entryId: 'daoyuan.worldbook.core_lore',
        kind: 'worldbook',
        status: 'unverified',
        sourceIndex: 0,
        enabled: false,
        diagnostics: [{
          code: 'CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING',
        }],
      },
      {
        entryId: 'daoyuan.regex.core_filter',
        kind: 'regex',
        status: 'unverified',
        sourceIndex: 0,
        enabled: true,
        diagnostics: [{
          code: 'CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING',
        }],
      },
    ]);
  });

  it('accepts only exact registered aliases without changing the selected core', async () => {
    const result = await bind(createCard({ cardName: 'DaoYuan Card' }));

    expect(result).toMatchObject({
      status: 'exact',
      coreVersion: '5.2.0',
      matchedNameKind: 'alias',
    });
  });

  it('binds Character definitions through their reviewed Worldbook locator', async () => {
    const manifest = createManifest();
    manifest.entries[0]!.entryId = 'daoyuan.character.core_actor';
    manifest.entries[0]!.kind = 'character';
    manifest.components[0]!.memberEntryIds[0] = 'daoyuan.character.core_actor';

    const result = await bind(createCard(), [manifest]);

    expect(result.entries[0]).toMatchObject({
      entryId: 'daoyuan.character.core_actor',
      kind: 'character',
      status: 'exact',
    });
  });

  it.each([
    ['surrounding whitespace', ' Café Card '],
    ['case folding', 'café Card'],
    ['Unicode normalization', 'Cafe\u0301 Card'],
    ['fuzzy version suffix', 'Café Card v5.2'],
  ])('rejects %s instead of inferring a CardManifest', async (_label, cardName) => {
    const result = await bind(createCard({ cardName }));

    expect(result).toEqual({
      status: 'unsupported-card',
      coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
      coreVersion: null,
      cardManifestHash: null,
      matchedNameKind: null,
      manifest: null,
      entries: [],
      regexImplementationGroups: [],
      diagnostics: [{ code: 'CARD_MANIFEST_NAME_MISMATCH' }],
    });
  });

  it('keeps locator identity while reporting body and switch changes as modified', async () => {
    const privateBody = 'PRIVATE_MODIFIED_BODY';
    const result = await bind(createCard({
      worldbooks: [{
        id: 7,
        comment: 'Core Lore',
        enabled: false,
        content: privateBody,
      }],
    }));

    expect(result.entries[0]).toMatchObject({
      entryId: 'daoyuan.worldbook.core_lore',
      kind: 'worldbook',
      status: 'modified',
      sourceIndex: 0,
      enabled: false,
      diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED' }],
    });
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(privateBody);
    expect(serialized).not.toContain('PRIVATE_CARD_VALUE');
  });

  it('reports an invalid local switch without discarding the located entry', async () => {
    const result = await bind(createCard({
      worldbooks: [{ id: 7, comment: 'Core Lore', content: 'official' }],
    }));

    expect(result.entries[0]).toMatchObject({
      status: 'modified',
      sourceIndex: 0,
      enabled: null,
      diagnostics: [
        { code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED' },
        { code: 'CARD_MANIFEST_ENTRY_ENABLED_INVALID' },
      ],
    });
  });

  it.each([
    ['duplicate complete locators', [
      { id: 7, comment: 'Core Lore', enabled: true, content: 'official' },
      { id: 7, comment: 'Core Lore', enabled: true, content: 'copy' },
    ]],
    ['a matching first line plus a duplicate UID with another title', [
      { id: 7, comment: 'Core Lore\nnotes', enabled: true, content: 'official' },
      { id: 7, comment: 'Other', enabled: true, content: 'copy' },
    ]],
    ['an exact locator plus partial ID evidence', [
      { id: 7, comment: 'Core Lore', enabled: true, content: 'official' },
      { id: 7, comment: false, enabled: true, content: 'copy' },
    ]],
  ])('isolates %s as ambiguous', async (_label, worldbooks) => {
    const result = await bind(createCard({ worldbooks }));

    expect(result.entries[0]).toMatchObject({
      entryId: 'daoyuan.worldbook.core_lore',
      kind: 'worldbook',
      status: 'ambiguous',
      sourceIndex: null,
      enabled: null,
      diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS' }],
    });
    expect(result.entries[1]?.status).toBe('exact');
  });

  it.each([
    { worldbooks: [{ id: 7, comment: 'Renamed Lore' }], candidateIndexes: [0] },
    { worldbooks: [{ id: 8, comment: 'Core Lore' }, { id: 7, comment: 'Renamed Lore' }], candidateIndexes: [1] },
    { worldbooks: [{ id: 7, comment: 'Core Lore' }, { id: 7, comment: 'Core Lore' }], candidateIndexes: [0, 1] },
  ])('retains safe, ordered UID evidence: %j', async ({ worldbooks, candidateIndexes }) => {
    const result = await bind(createCard({
      worldbooks: worldbooks.map((entry) => ({ ...entry, enabled: true, content: 'PRIVATE_BODY' })),
    }));
    expect(result.entries[0]).toMatchObject({
      status: candidateIndexes.length === 1 ? 'modified' : 'ambiguous',
      sourceIndex: candidateIndexes.length === 1 ? candidateIndexes[0] : null,
    });
    expect(result.entries[0]?.diagnostics).toEqual([{
      code: candidateIndexes.length === 1 ? 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED' : 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
      locatorEvidence: {
        entryId: 'daoyuan.worldbook.core_lore',
        sourceType: 'worldbook',
        expected: { sourceId: 7, sourceName: 'Core Lore' },
        candidates: candidateIndexes.map((sourceIndex) => ({
          sourceIndex, sourceId: worldbooks[sourceIndex]!.id, sourceName: worldbooks[sourceIndex]!.comment,
        })),
      },
    }]);
    expect(JSON.stringify(result.entries[0]?.diagnostics)).not.toContain('PRIVATE_BODY');
    expect(JSON.stringify(result.entries[0]?.diagnostics)).not.toContain('sha256:');
  });

  it('ignores a same-name Regex with another UUID when the target was renamed', async () => {
    const result = await bind(createCard({
      regexes: [{
        id: regexId,
        scriptName: 'Renamed Regex',
        disabled: false,
        findRegex: 'first',
      }, {
        id: '01890d57-02d8-4cc1-98a1-abcdefabcdef',
        scriptName: 'Core Regex',
        disabled: false,
        findRegex: 'second',
      }],
    }));

    expect(result.entries[1]).toMatchObject({
      entryId: 'daoyuan.regex.core_filter',
      kind: 'regex',
      status: 'modified',
      sourceIndex: 0,
      enabled: true,
      diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED' }],
    });
    expect(result.entries[0]?.status).toBe('exact');
  });

  it('isolates a malformed unmatched entry while preserving other exact coverage', async () => {
    const result = await bind(createCard({
      worldbooks: [{ id: -1, comment: false, enabled: true, content: 'private' }],
    }));

    expect(result.entries.map(({ entryId, status }) => ({ entryId, status }))).toEqual([
      { entryId: 'daoyuan.worldbook.core_lore', status: 'unmatched' },
      { entryId: 'daoyuan.regex.core_filter', status: 'exact' },
    ]);
    expect(result.entries[0]?.diagnostics).toEqual([
      {
        code: 'CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED',
        locatorEvidence: {
          entryId: 'daoyuan.worldbook.core_lore', sourceType: 'worldbook',
          expected: { sourceId: 7, sourceName: 'Core Lore' }, candidates: [],
        },
      },
    ]);
  });

  it('fails closed when a supposedly verified Index contains a name conflict', async () => {
    const conflicting = createManifest({
      coreVersion: '5.1.0',
      catalogVersion: 'v51',
      formalName: 'Café Card',
    });

    await expect(bind(createCard(), [createManifest(), conflicting])).rejects.toThrow();
  });

  it('rejects unknown future envelopes instead of treating them as current Manifest data', async () => {
    await expect(bind(createCard(), [{
      schemaVersion: 3,
      data: createManifest(),
    }])).rejects.toMatchObject({ name: 'ZodError' });
  });
});

describe('source-backed character scripts', () => {
  it('locates native scripts separately from Regexes and preserves renamed or edited scripts as addressable', async () => {
    const script = { id: regexId, name: 'Wiki', enabled: true, content: 'console.info("wiki");', info: '',
      button: { enabled: true, buttons: [] }, data: {}, export_with: { data: true, button: true } };
    const digest = await nativeSubtleForTest().digest('SHA-256', encoder.encode(canonicalizeJson(script)));
    const contentHash = `sha256:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
    const entryId = 'daoyuan.script.wiki';
    const manifest = cardManifestDataSchemaV1.parse({ ...createManifest(), contentVersion: 2 });
    manifest.components[0]!.memberEntryIds.push(entryId);
    manifest.entries.push({ entryId, kind: 'script', provenance: 'source-backed', defaultEnabled: true,
      sourceBinding: { sourceType: 'script', sourceId: script.id, sourceName: script.name, contentHash } });
    const wire = registryIndexWireSchemaV5.parse({ schemaVersion: 5, cardManifests: [compactRegistryCardManifest(manifest)],
      packages: [], openingDirectory: { sha256: 'a'.repeat(64), byteLength: 1 } });
    const pinned = await verifyRegistryIndexCanonicalBytes(encodeRegistryCanonicalJson(registryIndexWireSchemaV5, wire).bytes);
    const catalog = prepareLocalCardManifestCatalogV1(pinned);
    const card = createCard();
    const withScripts = (scripts: readonly unknown[]) => decodeLocalSnapshotBytes(encode({
      ...card, data: { ...card.data, extensions: { ...card.data.extensions, tavern_helper: { scripts } } },
    }));
    for (const changed of [false, true]) {
      const current = changed ? { ...script, name: 'My Wiki', content: 'console.info("custom wiki");' } : script;
      const snapshot = withScripts([{ type: 'script', id: 'bad-before', enabled: 'yes' },
        { type: 'script', ...current }, { type: 'script', id: 'bad-after', button: null }]);
      const binding = await bindLocalSnapshotToCardManifest(snapshot, catalog);
      expect(binding.entries.find((entry) => entry.entryId === entryId)).toMatchObject({
        kind: 'script', status: changed ? 'modified' : 'exact',
      });
    }
    const broken = withScripts([{ type: 'script', ...script, enabled: 'yes' }]);
    const brokenBinding = await bindLocalSnapshotToCardManifest(broken, catalog);
    expect(brokenBinding.entries.find(entry => entry.entryId === entryId))
      .toMatchObject({ status: 'unreadable', diagnostics: [] });
    const unknown = { ...broken, coverage: { ...broken.coverage, characterScripts: false }, scriptIssues: [] };
    expect((await bindLocalSnapshotToCardManifest(unknown, catalog)).entries.find(entry => entry.entryId === entryId))
      .toMatchObject({ status: 'unavailable', diagnostics: [] });
  });
});
