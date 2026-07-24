import { describe, expect, it } from 'vitest';

import {
  projectWorkshopTavernRegexObservableV1,
  projectWorkshopTavernWorldbookObservableV1,
  workshopTavernObservableHashPayloadV1,
} from '@daoyuan/catalog/embed/protocol';
import { canonicalizeJson } from '@daoyuan/catalog-data/workshop-card-manifests';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  RegistryIndexSchemaVersion,
  encodeRegistryCanonicalJson,
  decodeRegistryIndexWire,
  registryIndexWireSchemaV2,
  verifyRegistryCanonicalWireBytes,
} from '@/modules/registry/domain';

import {
  LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
  decodeLocalSnapshotBytes,
} from './local-snapshot';
import { bindLocalSnapshotToCardManifest } from './card-manifest-binding';
import { createLocalSnapshotFromWorkshopTavern } from './tavern-local-snapshot';

const encoder = new TextEncoder();
const regexId = '01890d57-02d8-4cc1-98a1-123456789abc';
const worldbookHash = 'sha256:23be90b81f53a40e9e604a42ad70bb0bed647bd2e864dd6abfffa9142350d5e5';
const regexHash = 'sha256:e271e5de7dcde5af5b06c32aab2bb82725777cda8f69e59f2e61ece2f7ad6ae6';

function encode(value: unknown): Uint8Array {
  return encoder.encode(JSON.stringify(value));
}

async function observableHash(value: Parameters<
  typeof workshopTavernObservableHashPayloadV1
>[0]): Promise<string> {
  const bytes = encoder.encode(canonicalizeJson(
    workshopTavernObservableHashPayloadV1(value),
  ));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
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
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'regex',
        sourceId: regexId,
        sourceName: 'Core Regex',
        contentHash: regexHash,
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
  const wire = decodeRegistryIndexWire({
    schemaVersion: 1,
    cardManifests: manifests,
    packages: [],
  });
  const encoded = encodeRegistryCanonicalJson(registryIndexWireSchemaV2, wire);
  const pinnedIndex = await verifyRegistryCanonicalWireBytes({
    lineage: 'registry-index',
    currentSchemaVersion: RegistryIndexSchemaVersion,
    schema: registryIndexWireSchemaV2,
    bytes: encoded.bytes,
    maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  });
  return bindLocalSnapshotToCardManifest(
    decodeLocalSnapshotBytes(encode(card)),
    pinnedIndex,
  );
}

function createTavernSnapshotFixture() {
  const worldbook = {
    uid: 7,
    name: 'Core Lore',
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
    content: 'official',
    probability: 100,
    recursion: {
      preventIncoming: false,
      preventOutgoing: false,
      delayUntil: null,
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
    worldbookEntries: [{
      sourceId: 'worldbook_0123456789',
      source: 'primary',
      managed: null,
      entry: worldbook,
    }],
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
    },
    environment: {
      runtime: {
        sillyTavernVersion: '1.18.0',
        tavernHelperVersion: '4.8.19',
      },
      extensions: [],
    },
    diagnostics: [],
  });
  return { worldbook, regex, snapshot };
}

describe('V1 exact local CardManifest binding', () => {
  it('rejects a merely decoded Registry Index as an identity authority', async () => {
    const bareIndex = decodeRegistryIndexWire({
      schemaVersion: 1,
      cardManifests: [createManifest()],
      packages: [],
    });
    await expect(bindLocalSnapshotToCardManifest(
      decodeLocalSnapshotBytes(encode(createCard())),
      bareIndex as never,
    )).rejects.toMatchObject({
      code: 'VERIFIED_PINNED_REGISTRY_INDEX_REQUIRED',
    });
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
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.entries)).toBe(true);
    expect(Object.isFrozen(result.manifest?.entries)).toBe(true);
  });

  it('binds Tavern snapshots by observable behavior without reverse V1 reconstruction', async () => {
    const { worldbook, regex, snapshot } = createTavernSnapshotFixture();
    const manifest = createManifest();
    const manifestWithObservableHashes = {
      ...manifest,
      entries: await Promise.all(manifest.entries.map(async (entry, index) => ({
        ...entry,
        sourceBinding: {
          ...entry.sourceBinding,
          tavernObservableHash: await observableHash(
            index === 0
              ? projectWorkshopTavernWorldbookObservableV1(worldbook)
              : projectWorkshopTavernRegexObservableV1(regex),
          ),
        },
      }))),
    };
    const wire = decodeRegistryIndexWire({
      schemaVersion: 1,
      cardManifests: [manifestWithObservableHashes],
      packages: [],
    });
    const encodedIndex = encodeRegistryCanonicalJson(
      registryIndexWireSchemaV2,
      wire,
    );
    const pinnedIndex = await verifyRegistryCanonicalWireBytes({
      lineage: 'registry-index',
      currentSchemaVersion: RegistryIndexSchemaVersion,
      schema: registryIndexWireSchemaV2,
      bytes: encodedIndex.bytes,
      maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES,
    });

    const result = await bindLocalSnapshotToCardManifest(snapshot, pinnedIndex);

    expect(result.entries).toMatchObject([
      { status: 'exact', enabled: false },
      { status: 'exact', enabled: true },
    ]);
  });

  it('does not misreport old Registry entries without Tavern hashes as modified', async () => {
    const { snapshot } = createTavernSnapshotFixture();
    const wire = decodeRegistryIndexWire({
      schemaVersion: 1,
      cardManifests: [createManifest()],
      packages: [],
    });
    const encodedIndex = encodeRegistryCanonicalJson(
      registryIndexWireSchemaV2,
      wire,
    );
    const pinnedIndex = await verifyRegistryCanonicalWireBytes({
      lineage: 'registry-index',
      currentSchemaVersion: RegistryIndexSchemaVersion,
      schema: registryIndexWireSchemaV2,
      bytes: encodedIndex.bytes,
      maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES,
    });

    const result = await bindLocalSnapshotToCardManifest(snapshot, pinnedIndex);

    expect(result.entries).toEqual([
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

    expect(result.entries[0]).toEqual({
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
    ['contradictory ID and name evidence', [
      { id: 7, comment: 'Renamed Lore', enabled: true, content: 'first' },
      { id: 8, comment: 'Core Lore', enabled: true, content: 'second' },
    ]],
    ['an exact locator plus a competing name', [
      { id: 7, comment: 'Core Lore', enabled: true, content: 'official' },
      { id: 8, comment: 'Core Lore', enabled: true, content: 'copy' },
    ]],
    ['an exact locator plus partial ID evidence', [
      { id: 7, comment: 'Core Lore', enabled: true, content: 'official' },
      { id: 7, comment: false, enabled: true, content: 'copy' },
    ]],
  ])('isolates %s as ambiguous', async (_label, worldbooks) => {
    const result = await bind(createCard({ worldbooks }));

    expect(result.entries[0]).toEqual({
      entryId: 'daoyuan.worldbook.core_lore',
      kind: 'worldbook',
      status: 'ambiguous',
      sourceIndex: null,
      enabled: null,
      diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS' }],
    });
    expect(result.entries[1]?.status).toBe('exact');
  });

  it('applies the same joint-evidence ambiguity rule to Regex locators', async () => {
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

    expect(result.entries[1]).toEqual({
      entryId: 'daoyuan.regex.core_filter',
      kind: 'regex',
      status: 'ambiguous',
      sourceIndex: null,
      enabled: null,
      diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS' }],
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
      { code: 'CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED' },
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
