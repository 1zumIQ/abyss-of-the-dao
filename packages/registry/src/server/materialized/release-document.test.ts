import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';

import { runPromise } from '@daoyuan/effect-kit/run';
import { readFailureKind } from '@daoyuan/monitoring/failure-phase';
import { WorkshopRegistryError } from '@daoyuan/registry/domain/errors';

import {
  identifyReleaseDocument,
  releaseDocumentWireSchemaV1,
  type ReleaseDocumentWireV1,
} from '@daoyuan/domain/registry/release-document';
import { decodeRegistryIndexWire } from '@daoyuan/domain/registry/snapshot';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';

import {
  MaterializedReleaseDocumentReadError,
  loadVerifiedMaterializedReleaseDocument,
  readVerifiedMaterializedReleaseDocument,
  type MaterializedReleaseDocumentByteFetcher,
  type MaterializedReleaseDocumentFailure,
  type VerifiedMaterializedReleaseDocumentV1,
} from './release-document';
import type { MaterializedRegistrySnapshot } from './registry-reader';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.materialized`;
const packageRecordId = '018f0000-0000-7000-8000-000000000001';
const entryId = 'entry_018f0000-0000-7000-8000-000000000002';
const assetId = 'asset_018f0000-0000-7000-8000-000000000003';
const version = '1.0.0';
const contentBaseUrl = 'https://workshop-content.example/';
const releaseDocumentPathname =
  `packages/${packageRecordId}/releases/${version}/release-document.json`;
const assetSha256 = 'a'.repeat(64);
const artifactSha256 = 'b'.repeat(64);

const releaseDocument = releaseDocumentWireSchemaV1.parse({
  schemaVersion: 1,
  package: {
    type: 'mod',
    id: packageId,
    name: `${publisherId}.materialized`,
    version,
    displayName: 'Materialized release',
    publisherId,
  },
  summary: 'Verified from one immutable ReleaseDocument',
  tags: ['story'],
  artifact: {
    sha256: artifactSha256,
    byteLength: 2_048,
    mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
  },
  dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
  conflicts: {},
  entries: {
    [entryId]: {
      type: 'regex',
      defaultEnabled: true,
      content: {
        id: '00000000-0000-4000-8000-000000000001',
        scriptName: 'Materialized release',
        disabled: false,
        runOnEdit: false,
        findRegex: 'materialized',
        trimStrings: [],
        replaceString: 'verified',
        placement: [1],
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
        markdownOnly: false,
        promptOnly: false,
      },
    },
  },
  ordering: {
    worldbookOrder: [],
    regexOrder: [entryId],
    styleOrder: [],
  },
  readme: '# Materialized\n\nVerified README.',
  styles: {},
  assets: {
    [assetId]: {
      label: 'Cover',
      path: 'assets/cover.webp',
      pathname:
        `packages/${packageRecordId}/releases/${version}/assets/${assetSha256}.webp`,
      normalizerVersion: 'static-lossless-webp-v3',
      blobId: `sha256:${assetSha256}`,
      sha256: assetSha256,
      byteLength: 128,
      mediaType: 'image/webp',
      width: 64,
      height: 96,
      blurDataURL: 'data:image/webp;base64,AAAA',
    },
  },
});

async function fixture(input: Readonly<{
  releaseAvailability?: 'available' | 'yanked';
  releaseSummary?: string;
  document?: ReleaseDocumentWireV1;
}> = {}) {
  const document = input.document ?? releaseDocument;
  const identity = await identifyReleaseDocument(document);
  const availability = input.releaseAvailability ?? 'available';
  const commonRelease = {
    version,
    availability,
    displayName: document.package.displayName,
    summary: input.releaseSummary ?? document.summary,
    tags: document.tags,
    publishedAt: '2026-07-20T00:00:00.000Z',
    counts: {
      dependencies: 1,
      conflicts: 0,
      worldbookEntries: Object.values(document.entries)
        .filter(({ type }) => type === 'worldbook').length,
      characterEntries: Object.values(document.entries)
        .filter(({ type }) => type === 'character').length,
      regexEntries: Object.values(document.entries)
        .filter(({ type }) => type === 'regex').length,
      styles: Object.keys(document.styles).length,
      assets: Object.keys(document.assets).length,
    },
    dependencies: document.dependencies,
    conflicts: document.conflicts,
    artifact: document.artifact,
    releaseDocument: {
      pathname: releaseDocumentPathname,
      sha256: identity.sha256,
      byteLength: identity.byteLength,
      mediaType: 'application/json',
    },
    thumbnail: null,
  } as const;
  const release = commonRelease;
  const index = decodeRegistryIndexWire({
    schemaVersion: 1,
    cardManifests: [],
    packages: [{
      packageId,
      type: 'mod',
      availability: 'available',
      publisher: {
        publisherId,
        currentDisplayName: 'Materialized publisher',
        currentAvatarUrl: null,
      },
      releases: [release],
    }],
  });
  const indexSha256 = 'c'.repeat(64);
  const descriptor = registrySnapshotDescriptorWireSchemaV1.parse({
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '1',
    createdAt: '2026-07-20T00:00:00.000Z',
    expiresAt: '2026-07-27T00:00:00.000Z',
    contentBaseUrl,
    indexPath: `workshop-static/registry/v1/indexes/${indexSha256}.json`,
    indexSha256,
    indexByteLength: 1,
    signature: {
      algorithm: 'Ed25519',
      keyId: 'preview-registry-v1',
      value: 'A'.repeat(86),
    },
  });
  return {
    snapshot: { descriptor, index } satisfies MaterializedRegistrySnapshot,
    bytes: identity.bytes,
    documentUrl: `${contentBaseUrl}${releaseDocumentPathname}`,
  } as const;
}

describe('verified materialized ReleaseDocument reads', () => {
  it('loads the exact verified document and its Index identities', async () => {
    const current = await fixture();
    const fetchBytes = vi.fn<MaterializedReleaseDocumentByteFetcher>(async () => (
      current.bytes
    ));

    const verified = await loadVerifiedMaterializedReleaseDocument(
      current.snapshot,
      packageId,
      version,
      fetchBytes,
    );

    expect(fetchBytes).toHaveBeenCalledWith(current.documentUrl, {
      cache: 'force-cache',
      expectedByteLength: current.bytes.byteLength,
    });
    expect(verified.document).toMatchObject({
      package: { id: packageId, version },
      readme: releaseDocument.readme,
    });
    expect(verified.workshopPackage.packageId).toBe(packageId);
    expect(verified.release).toMatchObject({ version, availability: 'available' });
  });

  it('rejects a yanked release before fetching bytes for an available-only read', async () => {
    const current = await fixture({ releaseAvailability: 'yanked' });
    const fetchBytes = vi.fn(async () => current.bytes);
    await expect(loadVerifiedMaterializedReleaseDocument(
      current.snapshot, packageId, version, fetchBytes, 'available',
    )).rejects.toMatchObject({ code: 'RELEASE_NOT_FOUND' });
    expect(fetchBytes).not.toHaveBeenCalled();
  });

  it('keeps the verified document readable for a yanked release', async () => {
    const current = await fixture({ releaseAvailability: 'yanked' });
    const verified = await loadVerifiedMaterializedReleaseDocument(
      current.snapshot,
      packageId,
      version,
      async () => current.bytes,
    );

    expect(verified.release.availability).toBe('yanked');
    expect(verified.document.readme).toBe(releaseDocument.readme);
  });

  it.each(['Index metadata', 'document identity'] as const)('rejects %s that disagrees with the indexed release', async (difference) => {
    const current = await fixture(difference === 'Index metadata'
      ? { releaseSummary: 'Hostile mutable summary' }
      : { document: releaseDocumentWireSchemaV1.parse({
          ...releaseDocument,
          package: { ...releaseDocument.package, version: '2.0.0' },
        }) });

    await expect(loadVerifiedMaterializedReleaseDocument(
      current.snapshot,
      packageId,
      version,
      async () => current.bytes,
    )).rejects.toEqual(new MaterializedReleaseDocumentReadError());
  });

  it('maps malformed and same-length tampered bytes to one public-safe read failure', async () => {
    const current = await fixture();
    const tampered = Uint8Array.from(current.bytes);
    tampered[tampered.byteLength - 1] ^= 1;
    for (const bytes of [new TextEncoder().encode('{"schemaVersion":1}'), tampered]) {
      await expect(loadVerifiedMaterializedReleaseDocument(
        current.snapshot,
        packageId,
        version,
        async () => bytes,
      )).rejects.toEqual(new MaterializedReleaseDocumentReadError());
    }
  });

  it('treats withdrawn and missing packages as absent before any object read', async () => {
    const current = await fixture();
    const withdrawnIndex = decodeRegistryIndexWire({
      schemaVersion: 1,
      cardManifests: [],
      packages: [{
        packageId,
        availability: 'withdrawn',
        releases: [{
          version,
          artifact: { sha256: artifactSha256 },
          dependencies: releaseDocument.dependencies,
          conflicts: {},
        }],
      }],
    });
    const fetchBytes = vi.fn<MaterializedReleaseDocumentByteFetcher>();

    await expect(loadVerifiedMaterializedReleaseDocument(
      { ...current.snapshot, index: withdrawnIndex },
      packageId,
      version,
      fetchBytes,
    )).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    await expect(loadVerifiedMaterializedReleaseDocument(
      current.snapshot,
      `mod:${publisherId}.missing`,
      version,
      fetchBytes,
    )).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    expect(fetchBytes).not.toHaveBeenCalled();
  });
});

describe('ReleaseDocument read failures', () => {
  it('refuses with tagged Registry errors that keep their class, name and code', async () => {
    const { snapshot, bytes } = await fixture({ releaseAvailability: 'yanked' });
    const refusal = (id: string, admission: 'listed' | 'available') => runPromise(Effect.flip(
      readVerifiedMaterializedReleaseDocument(snapshot, id, version, async () => bytes, admission),
    ));

    const missing = await refusal('not a package id', 'listed');
    const yanked = await refusal(packageId, 'available');

    expect(missing).toBeInstanceOf(WorkshopRegistryError);
    expect(missing).toMatchObject({
      _tag: 'RegistryPackageNotFound', name: 'WorkshopRegistryError', code: 'PACKAGE_NOT_FOUND', message: 'package not found',
    });
    expect(yanked).toBeInstanceOf(WorkshopRegistryError);
    expect(yanked).toMatchObject({
      _tag: 'RegistryReleaseNotFound', name: 'WorkshopRegistryError', code: 'RELEASE_NOT_FOUND', message: 'release not found',
    });
  });

  it('keeps what the fetch raised as the cause of the read failure', async () => {
    const { snapshot } = await fixture();
    const offline = new Error('Offline');
    for (const fetchBytes of [
      () => Promise.reject(offline),
      (): Promise<Uint8Array> => { throw offline; },
    ]) {
      const error: unknown = await loadVerifiedMaterializedReleaseDocument(snapshot, packageId, version, fetchBytes)
        .catch((raised: unknown) => raised);

      expect(error).toBeInstanceOf(MaterializedReleaseDocumentReadError);
      expect(error).toMatchObject({ cause: offline });
      expect(readFailureKind(error)).toBe('failure');
    }
  });

  it('leaves a bug a defect instead of a refusal or an outage', async () => {
    const { snapshot, bytes } = await fixture();
    const bug = new TypeError('evidence is broken');

    await expect(loadVerifiedMaterializedReleaseDocument(
      snapshot, packageId, version, async () => bytes, 'listed', { reuse: () => { throw bug; } },
    )).rejects.toBe(bug);
    expect(readFailureKind(bug)).toBe('defect');
  });

  it('makes a failure added to the read a type error in a consumer that declares what it leaves', () => {
    class ReleaseEmbargoed extends Data.TaggedError('ReleaseEmbargoed') {}
    type Read<E> = Effect.Effect<VerifiedMaterializedReleaseDocumentV1, E>;
    type Consumer = Effect.Effect<VerifiedMaterializedReleaseDocumentV1 | null, MaterializedReleaseDocumentReadError>;
    const orNull = {
      RegistryPackageNotFound: () => Effect.succeed(null),
      RegistryReleaseNotFound: () => Effect.succeed(null),
    };
    const consume = (read: Read<MaterializedReleaseDocumentFailure>): Consumer => read.pipe(Effect.catchTags(orNull));
    const consumeAdded = (read: Read<MaterializedReleaseDocumentFailure | ReleaseEmbargoed>): Consumer => (
      // @ts-expect-error -- the added failure is neither handled nor declared.
      read.pipe(Effect.catchTags(orNull))
    );

    expectTypeOf(readVerifiedMaterializedReleaseDocument).returns.toEqualTypeOf<Read<MaterializedReleaseDocumentFailure>>();
    expectTypeOf(consume).returns.toEqualTypeOf<Consumer>();
    expectTypeOf(consumeAdded).returns.toEqualTypeOf<Consumer>();
  });
});
