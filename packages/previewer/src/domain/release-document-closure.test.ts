import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { describe, expect, it } from 'vitest';

import {
  REGISTRY_PREVIEW_MAX_ENTRIES,
  REGISTRY_PREVIEW_MAX_RELEASES,
  encodeRegistryCanonicalJson,
  encodeRegistryIndexWire,
  registryAvailablePackageReleaseSchemaV1,
  registryAvailablePackageSchemaV1,
  registryIndexWireSchemaV1,
  RegistryIndexSchemaVersion,
  registryIndexWireSchemaV5,
  registryWithdrawnPackageSchemaV1,
  type RegistryAvailablePackageReleaseV1,
  type RegistryAvailablePackageV1,
  type RegistryPackageV1,
  verifyRegistryIndexBytesAgainstDescriptorV1,
} from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_ENTRIES } from '@daoyuan/domain/registry/snapshot-limits';
import {
  releaseDocumentWireSchemaV1,
  releaseDocumentWireSchemaV3,
  type ReleaseDocumentWireV1,
} from '@daoyuan/domain/registry/release-document';
import {
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
} from '@daoyuan/domain/tavern';

import {
  LOCAL_PREVIEW_CLOSURE_BUDGET_V1,
  ReleaseDocumentClosureHydrationError,
  composeHydratedReleaseDocumentEvidenceV1,
  hydrateExactReleaseDocumentClosureV1,
  hydratedReleaseDocumentClosuresEquivalentV1,
  localPreviewClosureWatermarksV1,
  type ExactPackageReleaseSelectionV1,
  type ExactReleaseDocumentBytesV1,
} from './release-document-closure';
import { type VerifiedPinnedRegistryIndexV1 } from './pinned-registry';

const utf8Encoder = new TextEncoder();
const artifactMediaType = DYMOD_ARTIFACT_MEDIA_TYPE;
const releaseDocumentMediaType = 'application/json' as const;
const dependencies = { 'daoyuan.core': '>=5.2.0 <6.0.0' } as const;

type EncodedReleaseFixture = Readonly<{
  packageId: string;
  version: string;
  release: RegistryAvailablePackageReleaseV1;
  document: ReleaseDocumentWireV1;
  bytes: Uint8Array;
}>;

function hexadecimalIdentity(seed: number): string {
  return seed.toString(16).padStart(64, '0');
}

function recordId(seed: number): string {
  return `018f0000-0000-7000-8000-${seed.toString(16).padStart(12, '0')}`;
}

function entryId(index: number): string {
  return `entry_018f0000-0000-7000-8000-${index.toString(16).padStart(12, '0')}`;
}

function regexId(index: number): string {
  return `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
}

function createEntries(count: number, content = 'verified') {
  const entries: Record<string, unknown> = {};
  const ordering: string[] = [];
  for (let index = 1; index <= count; index += 1) {
    const id = entryId(index);
    entries[id] = {
      type: 'regex',
      defaultEnabled: true,
      content: {
        id: regexId(index),
        scriptName: `Closure fixture ${index}`,
        disabled: false,
        runOnEdit: false,
        findRegex: 'fixture',
        trimStrings: [],
        replaceString: content,
        placement: [1],
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
        markdownOnly: false,
        promptOnly: false,
      },
    };
    ordering.push(id);
  }
  return { entries, ordering } as const;
}

function createReleaseDocumentInput(options: Readonly<{
  packageId: string;
  version: string;
  seed: number;
  entryCount?: number;
  readme?: string;
  summary?: string;
  content?: string;
}>): unknown {
  const entryProjection = createEntries(
    options.entryCount ?? 1,
    options.content,
  );
  const displayName = `Closure fixture ${options.seed}`;
  return {
    schemaVersion: 1,
    package: {
      type: 'dlc',
      id: options.packageId,
      name: options.packageId.slice('dlc:'.length),
      version: options.version,
      displayName,
    },
    summary: options.summary ?? 'A strict closure fixture',
    tags: ['story'],
    artifact: {
      sha256: hexadecimalIdentity(options.seed),
      byteLength: 1_024 + options.seed,
      mediaType: artifactMediaType,
    },
    dependencies,
    conflicts: {},
    entries: entryProjection.entries,
    ordering: {
      worldbookOrder: [],
      regexOrder: entryProjection.ordering,
      styleOrder: [],
    },
    readme: options.readme ?? '',
    styles: {},
    assets: {},
  };
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await nativeSubtleForTest().digest(
    'SHA-256',
    Uint8Array.from(bytes).buffer,
  );
  return Array.from(new Uint8Array(digest), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('');
}

async function createEncodedRelease(options: Readonly<{
  packageId: string;
  version?: string;
  seed: number;
  availability?: 'available' | 'yanked';
  entryCount?: number;
  targetByteLength?: number;
  documentSummary?: string;
  indexSummary?: string;
  content?: string;
}>): Promise<EncodedReleaseFixture> {
  const version = options.version ?? '1.0.0';
  const commonDocumentOptions = {
    packageId: options.packageId,
    version,
    seed: options.seed,
    entryCount: options.entryCount,
    summary: options.documentSummary,
    content: options.content,
  } as const;
  let documentInput = createReleaseDocumentInput(commonDocumentOptions);
  if (options.targetByteLength !== undefined) {
    const base = encodeRegistryCanonicalJson(
      releaseDocumentWireSchemaV1,
      documentInput,
    );
    const paddingLength = options.targetByteLength - base.byteLength;
    if (paddingLength < 0) throw new RangeError('Fixture target is too small');
    documentInput = createReleaseDocumentInput({
      ...commonDocumentOptions,
      readme: 'x'.repeat(paddingLength),
    });
  }

  const encoded = encodeRegistryCanonicalJson(
    releaseDocumentWireSchemaV1,
    documentInput,
  );
  if (
    options.targetByteLength !== undefined
    && encoded.byteLength !== options.targetByteLength
  ) {
    throw new RangeError('Fixture target byte length was not exact');
  }
  const document = releaseDocumentWireSchemaV1.parse(documentInput);
  const documentSha256 = await sha256(encoded.bytes);
  const releaseDocument = {
    pathname: `packages/${recordId(options.seed)}/releases/${version}/release-document.json`,
    sha256: documentSha256,
    byteLength: encoded.byteLength,
    mediaType: releaseDocumentMediaType,
  } as const;
  const artifact = document.artifact;
  const availability = options.availability ?? 'available';
  const release = registryAvailablePackageReleaseSchemaV1.parse({
    version,
    availability,
    displayName: document.package.displayName,
    summary: options.indexSummary ?? document.summary,
    tags: document.tags,
    publishedAt: '2026-07-20T00:00:00.000Z',
    counts: {
      dependencies: 1,
      conflicts: 0,
      worldbookEntries: 0,
      characterEntries: 0,
      regexEntries: Object.keys(document.entries).length,
      styles: 0,
      assets: 0,
    },
    dependencies,
    conflicts: {},
    thumbnail: null,
    artifact,
    releaseDocument,
  });
  return Object.freeze({
    packageId: options.packageId,
    version,
    release,
    document,
    bytes: encoded.bytes,
  });
}

function createAvailablePackage(
  packageId: string,
  releases: readonly EncodedReleaseFixture[],
): RegistryAvailablePackageV1 {
  return registryAvailablePackageSchemaV1.parse({
    packageId,
    type: 'dlc',
    availability: 'available',
    publisher: null,
    releases: releases.map(({ release }) => release),
  });
}

function createWithdrawnPackage(options: Readonly<{
  packageId: string;
  version?: string;
  seed: number;
}>): RegistryPackageV1 {
  return registryWithdrawnPackageSchemaV1.parse({
    packageId: options.packageId,
    availability: 'withdrawn',
    releases: [{
      version: options.version ?? '1.0.0',
      artifact: { sha256: hexadecimalIdentity(options.seed) },
      dependencies,
      conflicts: {},
    }],
  });
}

async function createIndex(
  packages: readonly RegistryPackageV1[],
): Promise<VerifiedPinnedRegistryIndexV1> {
  const indexInput = {
    schemaVersion: 1,
    cardManifests: [],
    packages,
  } as const;
  return pinIndexBytes(encodeRegistryCanonicalJson(registryIndexWireSchemaV1, indexInput));
}

async function pinIndexBytes(
  encoded: Readonly<{ bytes: Uint8Array; byteLength: number }>,
): Promise<VerifiedPinnedRegistryIndexV1> {
  const indexSha256 = await sha256(encoded.bytes);
  return verifyRegistryIndexBytesAgainstDescriptorV1({
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '1',
    createdAt: '2026-07-20T00:00:00.000Z',
    expiresAt: '2026-07-27T00:00:00.000Z',
    contentBaseUrl: 'https://workshop-content.example/',
    indexPath: `workshop-static/registry/v1/indexes/${indexSha256}.json`,
    indexSha256,
    indexByteLength: encoded.byteLength,
    signature: {
      algorithm: 'Ed25519',
      keyId: 'workshop-preview-v1',
      value: 'A'.repeat(86),
    },
  }, encoded.bytes);
}

let oversizedSelectionIndexPromise: Promise<VerifiedPinnedRegistryIndexV1> | undefined;

/** The release-budget comparison runs before any Index lookup, so the Index is empty. */
function getOversizedSelectionIndex() {
  oversizedSelectionIndexPromise ??= createIndex([]);
  return oversizedSelectionIndexPromise;
}

function selectionOf(
  fixture: Pick<EncodedReleaseFixture, 'packageId' | 'version'>,
): ExactPackageReleaseSelectionV1 {
  return Object.freeze({
    packageId: fixture.packageId,
    version: fixture.version,
  });
}

function documentOf(
  fixture: Pick<EncodedReleaseFixture, 'packageId' | 'version' | 'bytes'>,
): ExactReleaseDocumentBytesV1 {
  return Object.freeze({
    packageId: fixture.packageId,
    version: fixture.version,
    bytes: fixture.bytes,
  });
}

async function createDeterministicFixture() {
  const alpha = await createEncodedRelease({
    packageId: 'dlc:daoyuan.alpha',
    seed: 1,
  });
  const beta = await createEncodedRelease({
    packageId: 'dlc:daoyuan.beta',
    seed: 2,
    availability: 'yanked',
  });
  return {
    alpha,
    beta,
    index: await createIndex([
      createAvailablePackage(alpha.packageId, [alpha]),
      createAvailablePackage(beta.packageId, [beta]),
    ]),
  } as const;
}

let entryBoundaryFixturePromise: ReturnType<typeof createEntryBoundaryFixture> | undefined;

async function createEntryBoundaryFixture() {
  // Each document stays inside its own entry limit; only their sum reaches the
  // shared closure budget.
  const definitions = [
    ['dlc:daoyuan.entries_a', RELEASE_DOCUMENT_MAX_ENTRIES],
    ['dlc:daoyuan.entries_b', RELEASE_DOCUMENT_MAX_ENTRIES],
    ['dlc:daoyuan.entries_c', REGISTRY_PREVIEW_MAX_ENTRIES
      - (2 * RELEASE_DOCUMENT_MAX_ENTRIES)],
    ['dlc:daoyuan.entries_d', 1],
  ] as const;
  const releases = await Promise.all(definitions.map(
    ([packageId, entryCount], index) => createEncodedRelease({
      packageId,
      seed: 20 + index,
      entryCount,
    }),
  ));
  return Object.freeze({
    releases: Object.freeze(releases),
    index: await createIndex(releases.map((release) => (
      createAvailablePackage(release.packageId, [release])
    ))),
  });
}

function getEntryBoundaryFixture() {
  entryBoundaryFixturePromise ??= createEntryBoundaryFixture();
  return entryBoundaryFixturePromise;
}

describe('exact ReleaseDocument closure hydration', () => {
  it('verifies available and yanked documents and returns Index-order frozen output', async () => {
    const fixture = await createDeterministicFixture();
    const result = await hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections: [selectionOf(fixture.beta), selectionOf(fixture.alpha)],
      documents: [documentOf(fixture.beta), documentOf(fixture.alpha)],
    });

    expect(result.status).toBe('complete');
    expect(result.releases.map(({ packageId, availability }) => (
      [packageId, availability]
    ))).toEqual([
      ['dlc:daoyuan.alpha', 'available'],
      ['dlc:daoyuan.beta', 'yanked'],
    ]);
    expect(result.usage).toEqual({
      releases: 2,
      releaseDocumentBytes: fixture.alpha.bytes.byteLength
        + fixture.beta.bytes.byteLength,
      entries: 2,
    });
    expect(result.registryIndexIdentity).toEqual({
      sha256: fixture.index.identity.sha256,
      byteLength: fixture.index.identity.byteLength,
    });
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.releases)).toBe(true);
    expect(Object.isFrozen(result.releases[0])).toBe(true);
    expect(Object.isFrozen(result.releases[0]?.document.entries)).toBe(true);
    expect(Object.isFrozen(result.registryIndexIdentity)).toBe(true);
    expect(Object.isFrozen(result.usage)).toBe(true);
  });

  it('returns an explicit non-complete withdrawn gap and rejects bytes for it', async () => {
    const available = await createEncodedRelease({
      packageId: 'dlc:daoyuan.available',
      seed: 3,
    });
    const withdrawn = createWithdrawnPackage({
      packageId: 'dlc:daoyuan.withdrawn',
      seed: 4,
    });
    const index = await createIndex([
      createAvailablePackage(available.packageId, [available]),
      withdrawn,
    ]);
    const withdrawnSelection = {
      packageId: withdrawn.packageId,
      version: withdrawn.releases[0]!.version,
    } as const;

    const result = await hydrateExactReleaseDocumentClosureV1({
      index,
      selections: [selectionOf(available), withdrawnSelection],
      documents: [documentOf(available)],
    });

    expect(result.status).toBe('unverified-withdrawn');
    expect(result.releases).toHaveLength(1);
    expect(result.withdrawn).toEqual([{
      packageId: 'dlc:daoyuan.withdrawn',
      version: '1.0.0',
      verification: 'unverified-withdrawn',
    }]);
    expect(Object.hasOwn(result.withdrawn[0]!, 'document')).toBe(false);

    await expect(hydrateExactReleaseDocumentClosureV1({
      index,
      selections: [withdrawnSelection],
      documents: [{ ...documentOf(available), ...withdrawnSelection }],
    })).rejects.toMatchObject({
      code: 'RELEASE_DOCUMENT_CLOSURE_INVALID',
      reason: 'unexpected-document',
    });
  });

  it('rejects duplicate package selections before hydration', async () => {
    const fixture = await createDeterministicFixture();
    await expect(hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections: [selectionOf(fixture.alpha), selectionOf(fixture.alpha)],
      documents: [documentOf(fixture.alpha)],
    })).rejects.toMatchObject({
      code: 'RELEASE_DOCUMENT_CLOSURE_INVALID',
      reason: 'duplicate-selection',
    });
  });

  it('rejects missing, unexpected, and duplicate document inputs', async () => {
    const fixture = await createDeterministicFixture();
    await expect(hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections: [selectionOf(fixture.alpha)],
      documents: [],
    })).rejects.toMatchObject({ reason: 'missing-document' });

    await expect(hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections: [selectionOf(fixture.alpha)],
      documents: [{
        ...documentOf(fixture.alpha),
        version: '9.9.9',
      }],
    })).rejects.toMatchObject({ reason: 'unexpected-document' });

    await expect(hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections: [selectionOf(fixture.alpha)],
      documents: [documentOf(fixture.alpha), documentOf(fixture.alpha)],
    })).rejects.toMatchObject({ reason: 'duplicate-document' });
  });

  it('rejects an exact selection absent from the pinned Index', async () => {
    const fixture = await createDeterministicFixture();
    await expect(hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections: [{ packageId: fixture.alpha.packageId, version: '9.9.9' }],
      documents: [],
    })).rejects.toMatchObject({ reason: 'selection-not-in-snapshot' });
  });

  it('hydrates an authenticated script-bearing document with its script entry', async () => {
    const packageId = 'dlc:daoyuan.scripted';
    const version = '1.0.0';
    const scriptEntryId = entryId(1);
    const documentInput = {
      schemaVersion: 3,
      contentVersion: 2,
      package: { type: 'dlc', id: packageId, name: 'daoyuan.scripted', version, displayName: 'Scripted fixture' },
      summary: 'A script closure fixture',
      tags: ['story'],
      artifact: { sha256: hexadecimalIdentity(40), byteLength: 1_024, mediaType: artifactMediaType },
      dependencies,
      conflicts: {},
      entries: {
        [scriptEntryId]: {
          type: 'script',
          defaultEnabled: true,
          content: {
            name: 'Round counter', enabled: true, content: 'void 0;', info: '',
            button: { enabled: true, buttons: [] }, data: {}, export_with: { data: true, button: true },
          },
        },
      },
      openingPresets: {},
      ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [], openingPresetOrder: [], scriptOrder: [scriptEntryId] },
      readme: '',
      styles: {},
      assets: {},
    };
    const document = encodeRegistryCanonicalJson(releaseDocumentWireSchemaV3, documentInput);
    const index = await pinIndexBytes(encodeRegistryCanonicalJson(registryIndexWireSchemaV5, encodeRegistryIndexWire({
      schemaVersion: RegistryIndexSchemaVersion,
      cardManifests: [],
      openingDirectory: {
        pathname: `workshop-static/registry/v1/opening-directories/${'a'.repeat(64)}.json`,
        sha256: 'a'.repeat(64),
        byteLength: 65,
      },
      packages: [{
        packageId,
        type: 'dlc',
        availability: 'available',
        publisher: null,
        releases: [{
          version,
          availability: 'available',
          displayName: 'Scripted fixture',
          summary: 'A script closure fixture',
          tags: ['story'],
          contentVersion: 2,
          publishedAt: '2026-10-26T00:00:00.000Z',
          counts: {
            dependencies: 1, conflicts: 0, worldbookEntries: 0, characterEntries: 0,
            regexEntries: 0, scriptEntries: 1, styles: 0, assets: 0, openingPresets: 0,
          },
          dependencies,
          conflicts: {},
          thumbnail: null,
          artifact: documentInput.artifact,
          releaseDocument: {
            pathname: `packages/${recordId(40)}/releases/${version}/release-document.json`,
            sha256: await sha256(document.bytes),
            byteLength: document.byteLength,
            mediaType: releaseDocumentMediaType,
          },
        }],
      }],
    })));

    const closure = await hydrateExactReleaseDocumentClosureV1({
      index,
      selections: [{ packageId, version }],
      documents: [{ packageId, version, bytes: document.bytes }],
    });
    expect(closure).toMatchObject({ status: 'complete', usage: { entries: 1 } });
    expect(closure.releases[0]?.document.entries[scriptEntryId]).toEqual(
      documentInput.entries[scriptEntryId],
    );
  });

  it('wraps hostile identity and linkage failures without leaking wire facts', async () => {
    const privateSentinel = 'PRIVATE_RELEASE_BODY_SENTINEL';
    const hostile = await createEncodedRelease({
      packageId: 'dlc:daoyuan.hostile',
      seed: 5,
      documentSummary: privateSentinel,
      indexSummary: 'Different authenticated summary',
      content: privateSentinel,
    });
    const index = await createIndex([
      createAvailablePackage(hostile.packageId, [hostile]),
    ]);
    const error = await hydrateExactReleaseDocumentClosureV1({
      index,
      selections: [selectionOf(hostile)],
      documents: [documentOf(hostile)],
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ReleaseDocumentClosureHydrationError);
    expect(error).toMatchObject({ reason: 'document-verification-failed' });
    expect(String(error)).not.toContain(privateSentinel);
    expect(String(error)).not.toContain(hostile.release.releaseDocument.pathname);
    expect(String(error)).not.toContain(hostile.release.releaseDocument.sha256);
    expect((error as Error).cause).toBeUndefined();

    const corruptedBytes = Uint8Array.from(hostile.bytes);
    corruptedBytes[0] = utf8Encoder.encode('[')[0]!;
    await expect(hydrateExactReleaseDocumentClosureV1({
      index,
      selections: [selectionOf(hostile)],
      documents: [{ ...documentOf(hostile), bytes: corruptedBytes }],
    })).rejects.toMatchObject({
      code: 'RELEASE_DOCUMENT_CLOSURE_INVALID',
      reason: 'document-verification-failed',
    });
  });

  it('derives its closure release budget from the shared Tavern protocol ceiling', async () => {
    // One number for the installation closure: a previewable set is appliable.
    // These two lines mirror the production derivation, so they fail only if a
    // side starts hardcoding its own number; the capacity evidence is the
    // rejection below.
    expect(REGISTRY_PREVIEW_MAX_RELEASES).toBe(
      WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages,
    );
    expect(REGISTRY_PREVIEW_MAX_ENTRIES).toBe(
      WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries,
    );
    const overLimit = Array.from(
      { length: REGISTRY_PREVIEW_MAX_RELEASES + 1 },
      (_, index) => Object.freeze({
        packageId: `dlc:daoyuan.overflow_${index.toString().padStart(4, '0')}`,
        version: '1.0.0',
      }),
    );
    return expect(hydrateExactReleaseDocumentClosureV1({
      index: await getOversizedSelectionIndex(),
      selections: overLimit,
      documents: [],
    })).rejects.toMatchObject({
      code: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
      budget: 'previewReleases',
      actual: REGISTRY_PREVIEW_MAX_RELEASES + 1,
      limit: REGISTRY_PREVIEW_MAX_RELEASES,
    });
  });

  it('accepts the shared entry budget across documents and rejects the next entry', async () => {
    const fixture = await getEntryBoundaryFixture();
    const withinBudget = fixture.releases.slice(0, 3);
    const result = await hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections: withinBudget.map(selectionOf),
      documents: withinBudget.map(documentOf),
    });

    expect(result.usage.entries).toBe(REGISTRY_PREVIEW_MAX_ENTRIES);
    await expect(hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections: fixture.releases.map(selectionOf),
      documents: fixture.releases.map(documentOf),
    })).rejects.toMatchObject({
      code: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
      budget: 'previewEntries',
      actual: REGISTRY_PREVIEW_MAX_ENTRIES + 1,
      limit: REGISTRY_PREVIEW_MAX_ENTRIES,
    });
  }, 60_000);
});

describe('hydratedReleaseDocumentClosuresEquivalentV1', () => {
  it('coalesces repeated hydration of the same selections as equivalent', async () => {
    const fixture = await createDeterministicFixture();
    const selections = [selectionOf(fixture.alpha), selectionOf(fixture.beta)];
    const documents = [documentOf(fixture.alpha), documentOf(fixture.beta)];
    const first = await hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections,
      documents,
    });
    const second = await hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections,
      documents,
    });
    expect(first).not.toBe(second);
    expect(hydratedReleaseDocumentClosuresEquivalentV1(first, second)).toBe(true);
    const composed = composeHydratedReleaseDocumentEvidenceV1({
      sources: [first, second],
      selections,
    });
    expect(hydratedReleaseDocumentClosuresEquivalentV1(first, composed)).toBe(true);
    expect(hydratedReleaseDocumentClosuresEquivalentV1(null, null)).toBe(true);
    expect(hydratedReleaseDocumentClosuresEquivalentV1(first, null)).toBe(false);
    expect(hydratedReleaseDocumentClosuresEquivalentV1(null, second)).toBe(false);
  });

  it('detects different authenticated Index identities and selections', async () => {
    const fixture = await createDeterministicFixture();
    const base = await hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections: [selectionOf(fixture.alpha)],
      documents: [documentOf(fixture.alpha)],
    });
    const changedAlpha = await createEncodedRelease({
      packageId: fixture.alpha.packageId,
      seed: 1,
      content: 'Changed authenticated content',
    });
    const differentIndex = await hydrateExactReleaseDocumentClosureV1({
      index: await createIndex([
        createAvailablePackage(changedAlpha.packageId, [changedAlpha]),
      ]),
      selections: [selectionOf(changedAlpha)],
      documents: [documentOf(changedAlpha)],
    });
    expect(hydratedReleaseDocumentClosuresEquivalentV1(base, differentIndex))
      .toBe(false);
    expect(() => composeHydratedReleaseDocumentEvidenceV1({
      sources: [base, differentIndex],
      selections: [selectionOf(fixture.alpha)],
    })).toThrow(expect.objectContaining({ reason: 'index-verification-required' }));

    const otherSelection = await hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections: [selectionOf(fixture.beta)],
      documents: [documentOf(fixture.beta)],
    });
    expect(hydratedReleaseDocumentClosuresEquivalentV1(base, otherSelection))
      .toBe(false);
  });
});

describe('local preview closure water level', () => {
  const budget = LOCAL_PREVIEW_CLOSURE_BUDGET_V1;
  const atRatio = (limit: number) => limit * 0.75;

  it('warns exactly from the shared warning ratio upward', () => {
    expect(localPreviewClosureWatermarksV1({
      releases: atRatio(budget.releases) - 1,
      entries: 0,
      releaseDocumentBytes: 0,
    })).toEqual([]);
    expect(localPreviewClosureWatermarksV1({
      releases: atRatio(budget.releases),
      entries: atRatio(budget.entries),
      releaseDocumentBytes: atRatio(budget.releaseDocumentBytes),
    })).toEqual(['releases', 'entries', 'releaseDocumentBytes']);
  });

  it('stays silent about dimensions below the ratio', () => {
    expect(localPreviewClosureWatermarksV1({
      releases: budget.releases - 1,
      entries: atRatio(budget.entries) - 1,
      releaseDocumentBytes: atRatio(budget.releaseDocumentBytes) - 1,
    })).toEqual(['releases']);
    expect(localPreviewClosureWatermarksV1({
      releases: 1,
      entries: 1,
      releaseDocumentBytes: 1,
    })).toEqual([]);
  });
});
