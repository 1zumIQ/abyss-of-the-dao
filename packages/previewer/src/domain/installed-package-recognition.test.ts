import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  normalizeWorkshopTavernSnapshot,
  type WorkshopTavernSnapshotV1,
} from '@daoyuan/domain/tavern';

import {
  encodeRegistryCanonicalJson,
  registryIndexWireSchemaV1,
  verifyRegistryIndexCanonicalBytes,
} from '@daoyuan/domain/registry/snapshot';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  installableWorkshopEntryKindsAt,
} from '@daoyuan/domain/entry-content';
import { WORKSHOP_ENTRY_ORDER_GROUPS, workshopEntryOrderGroup } from '@daoyuan/domain/entry-content/facts';
import { beforeAll, describe, expect, it } from 'vitest';

import { decodeLocalSnapshotBytes, type LocalSnapshotV1 } from './local-snapshot';
import {
  installedEntrySourceKindV1,
  isWorkshopTavernLedgerPackageInventoryExactV1,
  isWorkshopTavernRecognizedInventoryCoveredByLedgerV1,
  recognizeInstalledPackageReleases,
} from './installed-package-recognition';
import { PREVIEWER_ENTRY_SOURCES } from './kinds';
import type { VerifiedPinnedRegistryIndexV1 } from './pinned-registry';
import { createLocalSnapshotFromWorkshopTavern } from './tavern-local-snapshot';

const encoder = new TextEncoder();

const AVAILABLE_PACKAGE_ID = 'dlc:daoyuan.available_pack';
const WITHDRAWN_PACKAGE_ID = 'dlc:daoyuan.withdrawn_pack';
const PUBLISHER_ID = `pub_v1_${'1'.repeat(32)}`;
const MOD_PACKAGE_ID = `mod:${PUBLISHER_ID}.community_pack`;

const AVAILABLE_SHA = 'a'.repeat(64);
const YANKED_SHA = 'b'.repeat(64);
const WITHDRAWN_SHA = 'c'.repeat(64);
const MOD_SHA = 'd'.repeat(64);

const ENTRY_A = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const ENTRY_B = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
const ENTRY_C = 'entry_01890d57-02d8-7cc1-98a1-123456789abe';
const REGEX_SOURCE_ID = '01890d57-02d8-4cc1-98a1-123456789abc';

function createAvailableRelease(input: Readonly<{
  packageRecordId: string;
  version: string;
  artifactSha256: string;
  availability: 'available' | 'yanked';
}>) {
  const base = {
    version: input.version,
    displayName: `Release ${input.version}`,
    summary: `Summary ${input.version}`,
    tags: ['story'],
    publishedAt: '2026-07-20T00:00:00.000Z',
    counts: {
      dependencies: 1,
      conflicts: 0,
      worldbookEntries: 1,
      characterEntries: 0,
      regexEntries: 0,
      styles: 0,
      assets: 0,
    },
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    thumbnail: null,
    releaseDocument: {
      pathname: `packages/${input.packageRecordId}/releases/${input.version}`
        + '/release-document.json',
      sha256: 'e'.repeat(64),
      byteLength: 1_024,
      mediaType: 'application/json',
    },
  } as const;

  if (input.availability === 'yanked') {
    return {
      ...base,
      availability: 'yanked',
      artifact: {
        sha256: input.artifactSha256,
        byteLength: 2_048,
        mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
      },
    } as const;
  }
  return {
    ...base,
    availability: 'available',
    artifact: {
      sha256: input.artifactSha256,
      byteLength: 2_048,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
  } as const;
}

async function createVerifiedRegistryIndex(): Promise<VerifiedPinnedRegistryIndexV1> {
  const index = registryIndexWireSchemaV1.parse({
    schemaVersion: 1,
    cardManifests: [],
    packages: [{
      packageId: AVAILABLE_PACKAGE_ID,
      type: 'dlc',
      availability: 'available',
      publisher: null,
      releases: [
        createAvailableRelease({
          packageRecordId: '01890d57-02d8-7cc1-98a1-123456789ab1',
          version: '2.0.0',
          artifactSha256: AVAILABLE_SHA,
          availability: 'available',
        }),
        createAvailableRelease({
          packageRecordId: '01890d57-02d8-7cc1-98a1-123456789ab1',
          version: '1.0.0',
          artifactSha256: YANKED_SHA,
          availability: 'yanked',
        }),
      ],
    }, {
      packageId: WITHDRAWN_PACKAGE_ID,
      availability: 'withdrawn',
      releases: [{
        version: '3.0.0',
        artifact: { sha256: WITHDRAWN_SHA },
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: {},
      }],
    }, {
      packageId: MOD_PACKAGE_ID,
      type: 'mod',
      availability: 'available',
      publisher: {
        publisherId: PUBLISHER_ID,
        currentDisplayName: 'Community Publisher',
        currentAvatarUrl: null,
      },
      releases: [createAvailableRelease({
        packageRecordId: '01890d57-02d8-7cc1-98a1-123456789ab2',
        version: '1.2.3',
        artifactSha256: MOD_SHA,
        availability: 'available',
      })],
    }],
  });
  const encoded = encodeRegistryCanonicalJson(registryIndexWireSchemaV1, index);
  return verifyRegistryIndexCanonicalBytes(encoded.bytes);
}

let registryIndex: VerifiedPinnedRegistryIndexV1;

beforeAll(async () => {
  registryIndex = await createVerifiedRegistryIndex();
});

function marker(input: Readonly<{
  packageId?: string;
  version?: string;
  artifactSha256Prefix?: string;
  entryId?: string;
  title?: string;
  namespace?: 'DLC' | 'MOD';
}> = {}): string {
  const packageId = input.packageId ?? AVAILABLE_PACKAGE_ID;
  const namespace = input.namespace
    ?? (packageId.startsWith('mod:') ? 'MOD' : 'DLC');
  return `[${namespace}][${input.title ?? 'Package title'}]`
    + `[${input.version ?? '2.0.0'}]`
    + `[${packageId}#${input.artifactSha256Prefix ?? AVAILABLE_SHA.slice(0, 16)}]`
    + `[${input.entryId ?? ENTRY_A}]`;
}

function createSnapshot(input: Readonly<{
  worldbooks?: readonly unknown[];
  regexes?: readonly unknown[];
}> = {}) {
  return decodeLocalSnapshotBytes(encoder.encode(JSON.stringify({
    data: {
      name: 'Private local card',
      character_book: { entries: input.worldbooks ?? [] },
      extensions: { regex_scripts: input.regexes ?? [] },
    },
  })));
}

function withInstallationLedger(snapshot: LocalSnapshotV1): LocalSnapshotV1 {
  return {
    ...snapshot,
    format: 'workshop-tavern-snapshot',
    tavern: {
      snapshotId: 'snapshot_recovery_recognition',
      installation: {
        installationId: '123e4567-e89b-42d3-a456-426614174000',
        revision: 1,
        registry: {
          trustDomain: 'preview',
          generation: '1',
          indexSha256: 'f'.repeat(64),
        },
        planHash: 'e'.repeat(64),
        packages: [{
          packageId: AVAILABLE_PACKAGE_ID,
          displayName: 'Available package',
          installationOwnership: 'automatic',
          version: '1.0.0',
          artifactSha256: YANKED_SHA,
          releaseDocumentSha256: 'd'.repeat(64),
          entries: [],
        }],
      },
      componentSelection: null,
      diagnostics: [{ code: 'installation-recovery-required' }],
      worldbookSources: [],
      regexSources: [],
    },
  } as unknown as LocalSnapshotV1;
}

function worldbook(comment: unknown, id = 1): unknown {
  return { id, comment, enabled: true, content: 'PRIVATE_WORLDBOOK_BODY' };
}

function regex(scriptName: unknown): unknown {
  return {
    id: REGEX_SOURCE_ID,
    scriptName,
    disabled: false,
    findRegex: 'PRIVATE_REGEX_BODY',
  };
}

function tavernSnapshot(): WorkshopTavernSnapshotV1 {
  const entries = [
    { entryId: ENTRY_A, kind: 'worldbook' as const },
    { entryId: ENTRY_B, kind: 'character' as const },
  ];
  return {
    snapshotId: 'snapshot_recognition_0123456789',
    cardName: 'Private local card',
    installation: {
      installationId: '123e4567-e89b-42d3-a456-426614174000',
      revision: 1,
      registry: {
        trustDomain: 'preview',
        generation: '1',
        indexSha256: 'f'.repeat(64),
      },
      planHash: 'e'.repeat(64),
      packages: [{
        packageId: AVAILABLE_PACKAGE_ID,
        displayName: '可读包名',
        installationOwnership: 'manual',
        version: '2.0.0',
        artifactSha256: AVAILABLE_SHA,
        releaseDocumentSha256: 'd'.repeat(64),
        entries: entries.map((entry) => ({
          ...entry,
          displayName: '同名条目',
          images: [],
        })),
      }],
    },
    componentSelection: null,
    worldbookEntries: entries.map((identity, index) => ({
      sourceId: `source_recognition_${index}`,
      source: 'managed-additional',
      managed: {
        packageId: AVAILABLE_PACKAGE_ID,
        version: '2.0.0',
        artifactSha256: AVAILABLE_SHA,
        ...identity,
      },
      entry: {
        uid: index + 1,
        name: '[DLC][可读包名][2.0.0][同名条目]',
        enabled: true,
        strategy: {
          type: 'constant',
          keys: [],
          keysSecondary: { logic: 'and_any', keys: [] },
          scanDepth: 'same_as_global',
        },
        position: { type: 'at_depth', role: 'system', depth: 4, order: 100 },
        content: 'PRIVATE_WORLDBOOK_BODY',
        probability: 100,
        recursion: {
          preventIncoming: false,
          preventOutgoing: false,
          delayUntil: null,
        },
        effect: { sticky: null, cooldown: null, delay: null },
      },
    })),
    regexes: [],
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
      runtime: { sillyTavernVersion: '1.18.0', tavernHelperVersion: '4.8.19' },
      extensions: [],
      regexExecution: {
        extensionEnabled: true,
        characterAllowed: true,
        activePreset: null,
      },
    },
    diagnostics: [],
  };
}

describe('installed entry sources', () => {
  it('observes each installable kind in the Tavern collection of its order group', () => {
    for (const kind of installableWorkshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)) {
      expect(installedEntrySourceKindV1(kind)).toBe(workshopEntryOrderGroup(kind));
    }
    expect(PREVIEWER_ENTRY_SOURCES.map(({ kind }) => kind)).toEqual(WORKSHOP_ENTRY_ORDER_GROUPS);
  });
});

describe('installed PackageRelease recognition', () => {
  it('recognizes managed Worldbook and character identities despite identical readable names', () => {
    const snapshot = createLocalSnapshotFromWorkshopTavern(tavernSnapshot());
    const recognition = recognizeInstalledPackageReleases(snapshot, registryIndex);

    expect(recognition).toMatchObject({
      markerCount: 2,
      releases: [{
        packageId: AVAILABLE_PACKAGE_ID,
        version: '2.0.0',
        artifactSha256: AVAILABLE_SHA,
        status: 'available',
        entryVerification: 'release-document-required',
        entries: [{ entryId: ENTRY_A }, { entryId: ENTRY_B }],
        diagnostics: [],
      }],
    });
    expect(isWorkshopTavernLedgerPackageInventoryExactV1(
      snapshot,
      snapshot.tavern!.installation!.packages[0]!,
      recognition,
    )).toBe(true);
    expect(isWorkshopTavernRecognizedInventoryCoveredByLedgerV1(snapshot, recognition))
      .toBe(true);
  });

  it.each([false, true])('recognizes renamed managed Regex through captured UUID and ledger (contradictory=%s)', (contradictory) => {
    const input = tavernSnapshot();
    input.installation!.packages[0]!.entries.push({ entryId: ENTRY_C, kind: 'regex', regexId: REGEX_SOURCE_ID });
    input.regexes = [{ sourceId: 'source_recognition_regex', managed: {
      packageId: AVAILABLE_PACKAGE_ID, version: '2.0.0', artifactSha256: AVAILABLE_SHA,
      entryId: ENTRY_C, kind: 'regex', regexId: contradictory ? '01890d57-02d8-4cc1-98a1-123456789abd' : REGEX_SOURCE_ID,
    }, regex: {
      id: REGEX_SOURCE_ID, scriptName: 'My readable filter', enabled: true, findRegex: 'a', replaceString: 'b',
      trimStrings: [], source: { userInput: false, aiOutput: true, slashCommand: false, worldInfo: false, reasoning: false },
      destination: { display: true, prompt: false }, runOnEdit: false, substituteRegex: 0, minDepth: null, maxDepth: null,
    } }];
    const snapshot = createLocalSnapshotFromWorkshopTavern(input);
    const recognition = recognizeInstalledPackageReleases(snapshot, registryIndex);
    const release = recognition.releases[0]!;
    expect(release.entries.find(({ entryId }) => entryId === ENTRY_C)).toMatchObject({
      sources: [{ kind: 'regex', sourceIndex: 0 }],
    });
    if (contradictory) {
      expect(release.diagnostics).toContainEqual({ code: 'PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION', effect: 'blocking' });
    } else {
      expect(release.diagnostics).toEqual([]);
      expect(isWorkshopTavernLedgerPackageInventoryExactV1(snapshot, snapshot.tavern!.installation!.packages[0]!, recognition)).toBe(true);
    }
  });

  it('ignores readable names without managed identities in Tavern and raw JSON', () => {
    const input = tavernSnapshot();
    input.worldbookEntries.forEach((entry) => { entry.managed = null; });
    const tavern = createLocalSnapshotFromWorkshopTavern(input);
    const raw = createSnapshot({
      worldbooks: input.worldbookEntries.map(({ entry }) => worldbook(entry.name)),
    });

    for (const snapshot of [tavern, raw]) {
      expect(recognizeInstalledPackageReleases(snapshot, registryIndex))
        .toEqual({ markerCount: 0, releases: [] });
    }
    expect(isWorkshopTavernLedgerPackageInventoryExactV1(
      tavern,
      tavern.tavern!.installation!.packages[0]!,
      recognizeInstalledPackageReleases(tavern, registryIndex),
    )).toBe(false);
  });

  it('retains shipped marker recognition when Tavern has no managed identity', () => {
    const input = tavernSnapshot();
    input.worldbookEntries.forEach((entry, index) => {
      entry.entry.name = marker({ entryId: index === 0 ? ENTRY_A : ENTRY_B });
      entry.managed = null;
    });
    const snapshot = createLocalSnapshotFromWorkshopTavern(input);
    const recognition = recognizeInstalledPackageReleases(snapshot, registryIndex);

    expect(recognition.releases[0]).toMatchObject({
      status: 'available', diagnostics: [],
    });
    expect(isWorkshopTavernLedgerPackageInventoryExactV1(
      snapshot,
      snapshot.tavern!.installation!.packages[0]!,
      recognition,
    )).toBe(true);
  });

  it('uses managed identity even when the display name resembles another valid legacy marker', () => {
    const input = tavernSnapshot();
    input.worldbookEntries[0]!.entry.name = marker({
      packageId: MOD_PACKAGE_ID,
      version: '1.2.3',
      artifactSha256Prefix: MOD_SHA.slice(0, 16),
    });
    const result = recognizeInstalledPackageReleases(
      createLocalSnapshotFromWorkshopTavern(input),
      registryIndex,
    );

    expect(result.releases).toHaveLength(1);
    expect(result.releases[0]).toMatchObject({
      packageId: AVAILABLE_PACKAGE_ID, diagnostics: [],
    });
  });

  it('compares all managed artifact hash bytes with the pinned Index', () => {
    const input = tavernSnapshot();
    const contradictoryHash = `${AVAILABLE_SHA.slice(0, 16)}${'f'.repeat(48)}`;
    input.installation!.packages[0]!.artifactSha256 = contradictoryHash;
    input.worldbookEntries.forEach((entry) => {
      entry.managed!.artifactSha256 = contradictoryHash;
    });
    const snapshot = createLocalSnapshotFromWorkshopTavern(input);
    const recognition = recognizeInstalledPackageReleases(snapshot, registryIndex);

    expect(recognition.releases[0]).toMatchObject({
      status: 'artifact-mismatch',
      artifactSha256: null,
      diagnostics: [{ code: 'PACKAGE_RELEASE_ARTIFACT_MISMATCH', effect: 'blocking' }],
    });
    expect(isWorkshopTavernRecognizedInventoryCoveredByLedgerV1(snapshot, recognition))
      .toBe(false);
  });

  it.each([
    ['missing ledger', 'PACKAGE_RELEASE_PACKAGE_CONTRADICTION'],
    ['package', 'PACKAGE_RELEASE_PACKAGE_CONTRADICTION'],
    ['version', 'PACKAGE_RELEASE_PACKAGE_CONTRADICTION'],
    ['hash', 'PACKAGE_RELEASE_ARTIFACT_MISMATCH'],
    ['entry', 'PACKAGE_RELEASE_ENTRY_CONTRADICTION'],
    ['kind', 'PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION'],
    ['regex kind', 'PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION'],
    ['source', 'PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION'],
  ] as const)('blocks managed %s contradictions without falling back to a valid marker', (field, code) => {
    const input = tavernSnapshot();
    const source = input.worldbookEntries[0]!;
    source.entry.name = marker();
    const managed = source.managed!;
    if (field === 'missing ledger') input.installation = null;
    if (field === 'package') managed.packageId = 'dlc:daoyuan.unowned_pack';
    if (field === 'version') managed.version = '9.0.0';
    if (field === 'hash') managed.artifactSha256 = `${AVAILABLE_SHA.slice(0, 16)}${'f'.repeat(48)}`;
    if (field === 'entry') managed.entryId = ENTRY_C;
    if (field === 'kind') managed.kind = 'character';
    if (field === 'regex kind') managed.kind = 'regex';
    if (field === 'source') source.source = 'primary';
    const snapshot = createLocalSnapshotFromWorkshopTavern(input);
    const recognition = recognizeInstalledPackageReleases(snapshot, registryIndex);

    expect(recognition.releases.flatMap(({ diagnostics }) => diagnostics))
      .toContainEqual({ code, effect: 'blocking' });
    expect(isWorkshopTavernRecognizedInventoryCoveredByLedgerV1(snapshot, recognition))
      .toBe(false);
  });

  it('blocks duplicate managed identities with distinct physical UIDs', () => {
    const input = tavernSnapshot();
    input.worldbookEntries[1]!.managed = { ...input.worldbookEntries[0]!.managed! };
    const result = recognizeInstalledPackageReleases(
      createLocalSnapshotFromWorkshopTavern(input), registryIndex,
    );

    expect(result.releases[0]?.diagnostics).toContainEqual({
      code: 'PACKAGE_RELEASE_ENTRY_DUPLICATE', effect: 'blocking',
    });
  });

  it('rejects malformed managed identity at the snapshot boundary before marker fallback', () => {
    const input = tavernSnapshot();
    input.worldbookEntries[0]!.entry.name = marker();
    input.worldbookEntries[0]!.managed!.artifactSha256 = AVAILABLE_SHA.slice(0, 16);

    expect(() => createLocalSnapshotFromWorkshopTavern(input)).toThrow();
  });

  it('aggregates strict Worldbook and Regex markers by exact machine identity', () => {
    const firstPrivateTitle = 'Private title alpha';
    const secondPrivateTitle = 'Private title beta';
    const result = recognizeInstalledPackageReleases(createSnapshot({
      worldbooks: [worldbook(marker({
        title: firstPrivateTitle,
        entryId: ENTRY_B,
      }))],
      regexes: [regex(marker({
        title: secondPrivateTitle,
        entryId: ENTRY_A,
      }))],
    }), registryIndex);

    expect(result).toEqual({
      markerCount: 2,
      releases: [{
        packageId: AVAILABLE_PACKAGE_ID,
        version: '2.0.0',
        artifactSha256Prefix: AVAILABLE_SHA.slice(0, 16),
        status: 'available',
        artifactSha256: AVAILABLE_SHA,
        analysisMode: 'full',
        entryVerification: 'release-document-required',
        entries: [{
          entryId: ENTRY_A,
          sources: [{ kind: 'regex', sourceIndex: 0 }],
        }, {
          entryId: ENTRY_B,
          sources: [{ kind: 'worldbook', sourceIndex: 0 }],
        }],
        diagnostics: [],
      }],
    });
    expect(JSON.stringify(result)).not.toContain(firstPrivateTitle);
    expect(JSON.stringify(result)).not.toContain(secondPrivateTitle);
    expect(JSON.stringify(result)).not.toContain('PRIVATE_WORLDBOOK_BODY');
    expect(JSON.stringify(result)).not.toContain('PRIVATE_REGEX_BODY');
  });

  it('uses comment/scriptName independently of unrelated local locator failures', () => {
    const result = recognizeInstalledPackageReleases(createSnapshot({
      worldbooks: [worldbook(marker(), -1)],
      regexes: [{
        id: 'not-a-uuid',
        scriptName: marker({ entryId: ENTRY_B }),
        disabled: false,
      }],
    }), registryIndex);

    expect(result.markerCount).toBe(2);
    expect(result.releases[0]).toMatchObject({
      status: 'available',
      entries: [{ entryId: ENTRY_A }, { entryId: ENTRY_B }],
    });
  });

  it('keeps yanked and withdrawn identities for history-only diagnosis', () => {
    const result = recognizeInstalledPackageReleases(createSnapshot({
      worldbooks: [
        worldbook(marker({
          version: '1.0.0',
          artifactSha256Prefix: YANKED_SHA.slice(0, 16),
        })),
        worldbook(marker({
          packageId: WITHDRAWN_PACKAGE_ID,
          version: '3.0.0',
          artifactSha256Prefix: WITHDRAWN_SHA.slice(0, 16),
          entryId: ENTRY_B,
        }), 2),
      ],
    }), registryIndex);

    expect(result.releases).toMatchObject([{
      packageId: AVAILABLE_PACKAGE_ID,
      status: 'yanked',
      artifactSha256: YANKED_SHA,
      analysisMode: 'history-diagnostic-only',
      entryVerification: 'release-document-required',
    }, {
      packageId: WITHDRAWN_PACKAGE_ID,
      status: 'withdrawn',
      artifactSha256: WITHDRAWN_SHA,
      analysisMode: 'history-diagnostic-only',
      entryVerification: 'unverified-withdrawn',
    }]);
  });

  it('returns no-verdict for a strict identity absent from the fixed Index', () => {
    const privateTitle = 'Release 2.0.0';
    const result = recognizeInstalledPackageReleases(createSnapshot({
      worldbooks: [worldbook(marker({
        packageId: 'dlc:daoyuan.unknown_pack',
        artifactSha256Prefix: 'f'.repeat(16),
        title: privateTitle,
      }))],
    }), registryIndex);

    expect(result.releases[0]).toEqual({
      packageId: 'dlc:daoyuan.unknown_pack',
      version: '2.0.0',
      artifactSha256Prefix: 'f'.repeat(16),
      status: 'not-in-snapshot',
      artifactSha256: null,
      analysisMode: 'unavailable',
      entryVerification: 'unavailable',
      entries: [{
        entryId: ENTRY_A,
        sources: [{ kind: 'worldbook', sourceIndex: 0 }],
      }],
      diagnostics: [{
        code: 'PACKAGE_RELEASE_NOT_IN_SNAPSHOT',
        effect: 'no-verdict',
      }],
    });
    expect(JSON.stringify(result)).not.toContain(privateTitle);
  });

  it('does not promote an unknown exact version to another version of the package', () => {
    const result = recognizeInstalledPackageReleases(createSnapshot({
      worldbooks: [worldbook(marker({ version: '9.9.9' }))],
    }), registryIndex);

    expect(result.releases[0]).toMatchObject({
      packageId: AVAILABLE_PACKAGE_ID,
      version: '9.9.9',
      status: 'not-in-snapshot',
      artifactSha256: null,
    });
  });

  it('blocks a known package and version with a contradictory artifact prefix', () => {
    const result = recognizeInstalledPackageReleases(createSnapshot({
      worldbooks: [worldbook(marker({
        artifactSha256Prefix: '0'.repeat(16),
      }))],
    }), registryIndex);

    expect(result.releases[0]).toMatchObject({
      status: 'artifact-mismatch',
      artifactSha256: null,
      analysisMode: 'unavailable',
      diagnostics: [{
        code: 'PACKAGE_RELEASE_ARTIFACT_MISMATCH',
        effect: 'blocking',
      }],
    });
  });

  it('keeps distinct prefixes as distinct groups and reports a package contradiction', () => {
    const result = recognizeInstalledPackageReleases(createSnapshot({
      worldbooks: [
        worldbook(marker({ artifactSha256Prefix: '0'.repeat(16) })),
        worldbook(marker({ entryId: ENTRY_B }), 2),
      ],
    }), registryIndex);

    expect(result.releases).toHaveLength(2);
    expect(result.releases.map((release) => release.artifactSha256Prefix)).toEqual([
      '0'.repeat(16),
      AVAILABLE_SHA.slice(0, 16),
    ]);
    for (const release of result.releases) {
      expect(release.diagnostics).toContainEqual({
        code: 'PACKAGE_RELEASE_PACKAGE_CONTRADICTION',
        effect: 'blocking',
      });
    }
  });

  it('reports multiple exact releases of one package without collapsing versions', () => {
    const result = recognizeInstalledPackageReleases(createSnapshot({
      worldbooks: [
        worldbook(marker({ entryId: ENTRY_B })),
        worldbook(marker({
          version: '1.0.0',
          artifactSha256Prefix: YANKED_SHA.slice(0, 16),
          entryId: ENTRY_C,
        }), 2),
      ],
    }), registryIndex);

    expect(result.releases.map(({ version, status }) => ({ version, status }))).toEqual([
      { version: '1.0.0', status: 'yanked' },
      { version: '2.0.0', status: 'available' },
    ]);
    expect(result.releases.every((release) => release.diagnostics.some((item) => (
      item.code === 'PACKAGE_RELEASE_PACKAGE_CONTRADICTION'
    )))).toBe(true);
  });

  it('keeps disjoint split releases recoverable when a ledger owns the package', () => {
    const result = recognizeInstalledPackageReleases(withInstallationLedger(
      createSnapshot({
        worldbooks: [
          worldbook(marker({ entryId: ENTRY_B })),
          worldbook(marker({
            version: '1.0.0',
            artifactSha256Prefix: YANKED_SHA.slice(0, 16),
            entryId: ENTRY_C,
          }), 2),
        ],
      }),
    ), registryIndex);

    expect(result.releases.map(({ version }) => version)).toEqual([
      '1.0.0',
      '2.0.0',
    ]);
    expect(result.releases.every((release) => release.diagnostics.every(
      ({ code }) => code !== 'PACKAGE_RELEASE_PACKAGE_CONTRADICTION',
    ))).toBe(true);
  });

  it('detects duplicate and cross-source claims for the same entry', () => {
    const result = recognizeInstalledPackageReleases(createSnapshot({
      worldbooks: [worldbook(marker())],
      regexes: [regex(marker())],
    }), registryIndex);

    expect(result.releases[0]?.entries).toEqual([{
      entryId: ENTRY_A,
      sources: [
        { kind: 'worldbook', sourceIndex: 0 },
        { kind: 'regex', sourceIndex: 0 },
      ],
    }]);
    expect(result.releases[0]?.diagnostics).toEqual([{
      code: 'PACKAGE_RELEASE_ENTRY_DUPLICATE',
      effect: 'blocking',
    }, {
      code: 'PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION',
      effect: 'blocking',
    }]);
  });

  it('detects one stable entry ID claimed by different packages', () => {
    const result = recognizeInstalledPackageReleases(createSnapshot({
      worldbooks: [
        worldbook(marker()),
        worldbook(marker({
          namespace: 'MOD',
          packageId: MOD_PACKAGE_ID,
          version: '1.2.3',
          artifactSha256Prefix: MOD_SHA.slice(0, 16),
        }), 2),
      ],
    }), registryIndex);

    expect(result.releases).toHaveLength(2);
    for (const release of result.releases) {
      expect(release.diagnostics).toContainEqual({
        code: 'PACKAGE_RELEASE_ENTRY_CONTRADICTION',
        effect: 'blocking',
      });
      expect(release.diagnostics).not.toContainEqual(expect.objectContaining({
        code: 'PACKAGE_RELEASE_PACKAGE_CONTRADICTION',
      }));
    }
  });

  it('ignores malformed, fuzzy, padded, and noncanonical marker-like names', () => {
    const exact = marker();
    const result = recognizeInstalledPackageReleases(createSnapshot({
      worldbooks: [
        worldbook('Release 2.0.0'),
        worldbook(exact.toLowerCase(), 2),
        worldbook(`prefix${exact}`, 3),
        worldbook(`${exact}suffix`, 4),
        worldbook(exact.replace(AVAILABLE_SHA.slice(0, 16), 'A'.repeat(16)), 5),
        worldbook(exact.replace(AVAILABLE_SHA.slice(0, 16), AVAILABLE_SHA), 6),
        worldbook(exact.replace('[DLC]', '[ DLC]'), 7),
      ],
    }), registryIndex);

    expect(result).toEqual({ markerCount: 0, releases: [] });
  });

  it('keeps private marker text out of code-only diagnostics', () => {
    const privateTitle = 'Private Secret Title';
    const privateMalformedName = '[DLC][PRIVATE MALFORMED SECRET]';
    const result = recognizeInstalledPackageReleases(createSnapshot({
      worldbooks: [
        worldbook(marker({
          packageId: 'dlc:daoyuan.private_unknown',
          artifactSha256Prefix: 'f'.repeat(16),
          title: privateTitle,
        })),
        worldbook(privateMalformedName, 2),
      ],
    }), registryIndex);

    const diagnostics = result.releases.flatMap((release) => release.diagnostics);
    expect(diagnostics).toEqual([{
      code: 'PACKAGE_RELEASE_NOT_IN_SNAPSHOT',
      effect: 'no-verdict',
    }]);
    expect(JSON.stringify(diagnostics)).not.toContain(privateTitle);
    expect(JSON.stringify(result)).not.toContain(privateMalformedName);
  });

  it('uses deterministic binary release, entry, source, and diagnostic ordering', () => {
    const result = recognizeInstalledPackageReleases(createSnapshot({
      worldbooks: [
        worldbook(marker({
          namespace: 'MOD',
          packageId: MOD_PACKAGE_ID,
          version: '1.2.3',
          artifactSha256Prefix: MOD_SHA.slice(0, 16),
          entryId: ENTRY_C,
        })),
        worldbook(marker({ entryId: ENTRY_B }), 2),
        worldbook(marker({ entryId: ENTRY_A }), 3),
      ],
      regexes: [regex(marker({ entryId: ENTRY_A }))],
    }), registryIndex);

    expect(result.releases.map((release) => release.packageId)).toEqual([
      AVAILABLE_PACKAGE_ID,
      MOD_PACKAGE_ID,
    ]);
    expect(result.releases[0]?.entries.map((entry) => entry.entryId)).toEqual([
      ENTRY_A,
      ENTRY_B,
    ]);
    expect(result.releases[0]?.entries[0]?.sources).toEqual([
      { kind: 'worldbook', sourceIndex: 2 },
      { kind: 'regex', sourceIndex: 0 },
    ]);
    expect(result.releases[0]?.diagnostics.map((item) => item.code)).toEqual([
      'PACKAGE_RELEASE_ENTRY_DUPLICATE',
      'PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION',
    ]);
  });
});

describe('installed Tavern Helper script recognition', () => {
  const scriptId = '7c0e4a9b-3d2f-4e1a-8b6c-5d4e3f2a1b0c';
  const script = {
    id: scriptId,
    name: 'Status panel',
    enabled: true,
    content: 'globalThis.status = 1;',
    info: '',
    button: { enabled: true, buttons: [] },
    data: {},
    export_with: { data: true, button: true },
  };
  const managed = {
    packageId: AVAILABLE_PACKAGE_ID,
    version: '2.0.0',
    artifactSha256: AVAILABLE_SHA,
    entryId: ENTRY_C,
    kind: 'script' as const,
    scriptId,
  };

  /** A current capture whose Ledger may record the script entry. */
  function scriptCapture(options: Readonly<{ recorded: boolean; managed: typeof managed | null }>) {
    const base = normalizeWorkshopTavernSnapshot(tavernSnapshot());
    const installation = base.installation!;
    return createLocalSnapshotFromWorkshopTavern({
      ...base,
      installation: {
        ...installation,
        packages: installation.packages.map((pkg) => ({
          ...pkg,
          entries: [
            ...pkg.entries,
            ...(options.recorded ? [{ entryId: ENTRY_C, kind: 'script' as const, scriptId }] : []),
          ],
        })),
      },
      scripts: [{ sourceId: 'source_recognition_script', managed: options.managed, script }],
      coverage: { ...base.coverage, characterScripts: true, scriptExecution: true },
      environment: { ...base.environment, scriptExecution: { characterEnabled: true } },
    });
  }

  it('claims a script entry only through the captured Ledger', () => {
    const snapshot = scriptCapture({ recorded: true, managed });
    const recognition = recognizeInstalledPackageReleases(snapshot, registryIndex);

    expect(recognition.releases).toMatchObject([{
      packageId: AVAILABLE_PACKAGE_ID,
      entries: [
        { entryId: ENTRY_A },
        { entryId: ENTRY_B },
        { entryId: ENTRY_C, sources: [{ kind: 'script', sourceIndex: 0 }] },
      ],
      diagnostics: [],
    }]);
    expect(isWorkshopTavernLedgerPackageInventoryExactV1(
      snapshot,
      snapshot.tavern!.installation!.packages[0]!,
      recognition,
    )).toBe(true);
  });

  it('never claims a script by its name, code or ID alone', () => {
    // The capture has no Ledger record for it: the host reports it unmanaged.
    const unrecorded = recognizeInstalledPackageReleases(
      scriptCapture({ recorded: false, managed: null }),
      registryIndex,
    );
    expect(unrecorded.releases[0]?.entries.map(({ entryId }) => entryId))
      .toEqual([ENTRY_A, ENTRY_B]);

    // A card file of the same character carries no Ledger at all.
    const card = decodeLocalSnapshotBytes(encoder.encode(JSON.stringify({
      data: {
        name: 'Private local card',
        character_book: { entries: [] },
        extensions: {
          regex_scripts: [],
          tavern_helper: { scripts: [{ type: 'script', ...script }] },
        },
      },
    })));
    expect(card.projection.scripts).toHaveLength(1);
    expect(recognizeInstalledPackageReleases(card, registryIndex)).toEqual({
      markerCount: 0,
      releases: [],
    });
  });

  it('reports a managed script whose ID contradicts the Ledger record', () => {
    const recognition = recognizeInstalledPackageReleases(
      scriptCapture({
        recorded: true,
        managed: { ...managed, scriptId: '7c0e4a9b-3d2f-4e1a-8b6c-5d4e3f2a1b0d' },
      }),
      registryIndex,
    );
    expect(recognition.releases[0]?.diagnostics.map(({ code }) => code))
      .toContain('PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION');
  });
});
