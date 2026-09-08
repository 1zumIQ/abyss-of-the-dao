import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/catalog/embed/protocol/workshop-dymod/media-types';

import { describe, expect, it } from 'vitest';

import {
  REGISTRY_PREVIEW_MAX_ENTRIES,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  REGISTRY_PREVIEW_MAX_RELEASES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  decodeRegistryIndexWire,
  encodeRegistryCanonicalJson,
  registryAvailablePackageReleaseSchemaV1,
  registryAvailablePackageSchemaV1,
  registryIndexWireSchemaV1,
  registryWithdrawnPackageSchemaV1,
  releaseDocumentWireSchemaV1,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  type RegistryAvailablePackageReleaseV1,
  type RegistryAvailablePackageV1,
  type RegistryPackageV1,
  type ReleaseDocumentWireV1,
} from '@/modules/registry/domain';

import {
  ReleaseDocumentClosureHydrationError,
  hydrateExactReleaseDocumentClosureV1,
  hydratedReleaseDocumentClosuresEquivalentV1,
  type ExactPackageReleaseSelectionV1,
  type ExactReleaseDocumentBytesV1,
  type VerifiedPinnedRegistryIndexV1,
} from './release-document-closure';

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
  const digest = await globalThis.crypto.subtle.digest(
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
  const encoded = encodeRegistryCanonicalJson(registryIndexWireSchemaV1, indexInput);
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

let byteBoundaryFixturePromise: ReturnType<typeof createByteBoundaryFixture> | undefined;

async function createByteBoundaryFixture() {
  const definitions = [
    ['dlc:daoyuan.bytes_a', RELEASE_DOCUMENT_MAX_CANONICAL_BYTES],
    ['dlc:daoyuan.bytes_b', RELEASE_DOCUMENT_MAX_CANONICAL_BYTES],
    [
      'dlc:daoyuan.bytes_c',
      REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES
        - (2 * RELEASE_DOCUMENT_MAX_CANONICAL_BYTES),
    ],
    ['dlc:daoyuan.bytes_d', 1_024],
  ] as const;
  const fixtures = await Promise.all(definitions.map(
    ([packageId, targetByteLength], index) => createEncodedRelease({
      packageId,
      seed: index + 10,
      targetByteLength,
    }),
  ));
  return Object.freeze({
    fixtures: Object.freeze(fixtures),
    index: await createIndex(fixtures.map((fixture) => (
      createAvailablePackage(fixture.packageId, [fixture])
    ))),
  });
}

function getByteBoundaryFixture() {
  byteBoundaryFixturePromise ??= createByteBoundaryFixture();
  return byteBoundaryFixturePromise;
}

let entryBoundaryFixturePromise: ReturnType<typeof createEntryBoundaryFixture> | undefined;

async function createEntryBoundaryFixture() {
  const boundary = await createEncodedRelease({
    packageId: 'dlc:daoyuan.entries_a',
    seed: 20,
    entryCount: REGISTRY_PREVIEW_MAX_ENTRIES,
  });
  const overflow = await createEncodedRelease({
    packageId: 'dlc:daoyuan.entries_b',
    seed: 21,
  });
  return Object.freeze({
    boundary,
    overflow,
    index: await createIndex([
      createAvailablePackage(boundary.packageId, [boundary]),
      createAvailablePackage(overflow.packageId, [overflow]),
    ]),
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

  it('rejects a merely decoded mutable Index in place of a verified pinned handle', async () => {
    const fixture = await createDeterministicFixture();
    const unverifiedIndex = Object.freeze({
      ...fixture.index,
      current: decodeRegistryIndexWire(JSON.parse(fixture.index.identity.canonicalJson)),
    });

    await expect(hydrateExactReleaseDocumentClosureV1({
      index: unverifiedIndex,
      selections: [selectionOf(fixture.alpha)],
      documents: [documentOf(fixture.alpha)],
    })).rejects.toMatchObject({
      code: 'RELEASE_DOCUMENT_CLOSURE_INVALID',
      reason: 'index-verification-required',
    });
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

  it('accepts exactly 64 releases and rejects the next one as a client profile limit', async () => {
    const fixtures = await Promise.all(Array.from(
      { length: REGISTRY_PREVIEW_MAX_RELEASES },
      (_, index) => createEncodedRelease({
        packageId: `dlc:daoyuan.release_${index.toString().padStart(3, '0')}`,
        seed: index + 100,
      }),
    ));
    const index = await createIndex(fixtures.map((fixture) => (
      createAvailablePackage(fixture.packageId, [fixture])
    )));
    const result = await hydrateExactReleaseDocumentClosureV1({
      index,
      selections: fixtures.map(selectionOf),
      documents: fixtures.map(documentOf),
    });

    expect(result.usage.releases).toBe(REGISTRY_PREVIEW_MAX_RELEASES);
    await expect(hydrateExactReleaseDocumentClosureV1({
      index,
      selections: [
        ...fixtures.map(selectionOf),
        { packageId: 'dlc:daoyuan.release_overflow', version: '1.0.0' },
      ],
      documents: [],
    })).rejects.toMatchObject({
      code: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
      budget: 'previewReleases',
      actual: REGISTRY_PREVIEW_MAX_RELEASES + 1,
      limit: REGISTRY_PREVIEW_MAX_RELEASES,
    });
  }, 30_000);

  it('accepts exactly 4096 entries and rejects the next one as a client profile limit', async () => {
    const fixture = await getEntryBoundaryFixture();
    const result = await hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections: [selectionOf(fixture.boundary)],
      documents: [documentOf(fixture.boundary)],
    });

    expect(result.usage.entries).toBe(REGISTRY_PREVIEW_MAX_ENTRIES);
    await expect(hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections: [
        selectionOf(fixture.boundary),
        selectionOf(fixture.overflow),
      ],
      documents: [
        documentOf(fixture.boundary),
        documentOf(fixture.overflow),
      ],
    })).rejects.toMatchObject({
      code: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
      budget: 'previewEntries',
      actual: REGISTRY_PREVIEW_MAX_ENTRIES + 1,
      limit: REGISTRY_PREVIEW_MAX_ENTRIES,
    });
  }, 30_000);

  it('accepts exactly 32 MiB and rejects an over-limit closure', async () => {
    const fixture = await getByteBoundaryFixture();
    const exact = fixture.fixtures.slice(0, 3);
    const result = await hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections: exact.map(selectionOf),
      documents: exact.map(documentOf),
    });

    expect(result.usage.releaseDocumentBytes).toBe(
      REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
    );
    await expect(hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections: fixture.fixtures.map(selectionOf),
      documents: fixture.fixtures.map(documentOf),
    })).rejects.toMatchObject({
      code: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
      budget: 'previewReleaseDocumentBytes',
      actual: REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES
        + fixture.fixtures[3]!.bytes.byteLength,
      limit: REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
    });
  }, 60_000);
});

describe('hydratedReleaseDocumentClosuresEquivalentV1', () => {
  it('treats repeated hydration of the same selections as equivalent', async () => {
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
    expect(hydratedReleaseDocumentClosuresEquivalentV1(null, null)).toBe(true);
    expect(hydratedReleaseDocumentClosuresEquivalentV1(first, null)).toBe(false);
    expect(hydratedReleaseDocumentClosuresEquivalentV1(null, second)).toBe(false);
  });

  it('detects canonical byte and selection differences', async () => {
    const fixture = await createDeterministicFixture();
    const base = await hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections: [selectionOf(fixture.alpha)],
      documents: [documentOf(fixture.alpha)],
    });
    const differentBytes = Object.freeze({
      ...base,
      releases: Object.freeze(base.releases.map((release) => Object.freeze({
        ...release,
        canonicalBytes: Uint8Array.from([0]),
      }))),
    });
    expect(hydratedReleaseDocumentClosuresEquivalentV1(base, differentBytes))
      .toBe(false);

    const otherSelection = await hydrateExactReleaseDocumentClosureV1({
      index: fixture.index,
      selections: [selectionOf(fixture.beta)],
      documents: [documentOf(fixture.beta)],
    });
    expect(hydratedReleaseDocumentClosuresEquivalentV1(base, otherSelection))
      .toBe(false);
  });
});
