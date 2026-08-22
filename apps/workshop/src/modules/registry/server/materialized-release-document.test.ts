import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/catalog/embed/protocol/workshop-dymod/media-types';

import { describe, expect, it, vi } from 'vitest';

import {
  identifyReleaseDocument,
  decodeRegistryIndexWire,
  registrySnapshotDescriptorWireSchemaV1,
  releaseDocumentWireSchemaV2,
  type ReleaseDocumentWireV2,
} from '@/modules/registry/domain';

import {
  MaterializedReleaseDocumentReadError,
  loadMaterializedReleaseDocumentProjection,
  type MaterializedReleaseDocumentByteFetcher,
} from './materialized-release-document';
import type { MaterializedRegistrySnapshot } from './materialized-registry-reader';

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

const releaseDocument = releaseDocumentWireSchemaV2.parse({
  schemaVersion: 2,
  package: {
    type: 'mod',
    id: packageId,
    name: `${publisherId}.materialized`,
    version,
    displayName: 'Materialized release',
    publisherId,
  },
  summary: 'Verified from one immutable ReleaseDocument',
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
  document?: ReleaseDocumentWireV2;
}> = {}) {
  const document = input.document ?? releaseDocument;
  const identity = await identifyReleaseDocument(document);
  const availability = input.releaseAvailability ?? 'available';
  const commonRelease = {
    version,
    availability,
    displayName: document.package.displayName,
    summary: input.releaseSummary ?? document.summary,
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
  } as const;
  const release = availability === 'available'
    ? {
        ...commonRelease,
        artifact: {
          ...commonRelease.artifact,
          pathname: `packages/${packageRecordId}/releases/${version}/artifact.dymod`,
        },
      }
    : commonRelease;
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

describe('materialized ReleaseDocument SSR projection', () => {
  it('verifies the immutable bytes and projects bounded public sections', async () => {
    const current = await fixture();
    const fetchBytes = vi.fn<MaterializedReleaseDocumentByteFetcher>(async () => (
      current.bytes
    ));

    const projection = await loadMaterializedReleaseDocumentProjection(
      current.snapshot,
      packageId,
      version,
      fetchBytes,
    );

    expect(fetchBytes).toHaveBeenCalledWith(current.documentUrl, {
      cache: 'force-cache',
      expectedByteLength: current.bytes.byteLength,
    });
    expect(projection.readme).toMatchObject({
      packageId,
      version,
      preview: releaseDocument.readme,
      previewTruncated: false,
    });
    expect(projection.entries.entries).toEqual([{
      entryId,
      kind: 'regex',
      ordinal: 0,
      defaultEnabled: true,
    }]);
    expect(projection.assets.assets).toEqual([expect.objectContaining({
      assetId,
      mimeType: 'image/webp',
      url: `${contentBaseUrl}${releaseDocument.assets[assetId]!.pathname}`,
    })]);
    expect(projection.readme.allowedImageUrls).toEqual([
      `${contentBaseUrl}${releaseDocument.assets[assetId]!.pathname}`,
    ]);
    expect(projection.relations).toMatchObject({
      availability: 'available',
      dependencies: [{ targetId: 'daoyuan.core', range: '>=5.2.0 <6.0.0' }],
      completeArtifactUrl: expect.stringContaining('/artifact'),
    });
  });

  it('keeps a yanked document readable while structurally withholding install links', async () => {
    const current = await fixture({ releaseAvailability: 'yanked' });
    const projection = await loadMaterializedReleaseDocumentProjection(
      current.snapshot,
      packageId,
      version,
      async () => current.bytes,
    );

    expect(projection.relations).toMatchObject({ availability: 'yanked' });
    expect('completeArtifactUrl' in projection.relations).toBe(false);
  });

  it('bounds entry inventory before it becomes an RSC projection', async () => {
    const entryIds = Array.from({ length: 81 }, (_, index) => (
      `entry_018f0000-0000-7000-8000-${String(index + 10).padStart(12, '0')}`
    ));
    const entries = Object.fromEntries(entryIds.map((currentEntryId) => [
      currentEntryId,
      releaseDocument.entries[entryId],
    ]));
    const document = releaseDocumentWireSchemaV2.parse({
      ...releaseDocument,
      entries,
      ordering: {
        ...releaseDocument.ordering,
        regexOrder: entryIds,
      },
    });
    const current = await fixture({ document });

    const projection = await loadMaterializedReleaseDocumentProjection(
      current.snapshot,
      packageId,
      version,
      async () => current.bytes,
    );

    expect(projection.entries).toMatchObject({
      totalCount: 81,
      truncated: true,
    });
    expect(projection.entries.entries).toHaveLength(80);
    expect(projection.entries.entries.at(-1)?.entryId).toBe(entryIds[79]);
  });

  it('fails closed when verified bytes disagree with duplicated Index facts', async () => {
    const current = await fixture({ releaseSummary: 'Hostile mutable summary' });

    await expect(loadMaterializedReleaseDocumentProjection(
      current.snapshot,
      packageId,
      version,
      async () => current.bytes,
    )).rejects.toEqual(new MaterializedReleaseDocumentReadError());
  });

  it('maps malformed bytes to one public-safe read failure', async () => {
    const current = await fixture();

    await expect(loadMaterializedReleaseDocumentProjection(
      current.snapshot,
      packageId,
      version,
      async () => new TextEncoder().encode('{"schemaVersion":1}'),
    )).rejects.toEqual(new MaterializedReleaseDocumentReadError());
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

    await expect(loadMaterializedReleaseDocumentProjection(
      { ...current.snapshot, index: withdrawnIndex },
      packageId,
      version,
      fetchBytes,
    )).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    await expect(loadMaterializedReleaseDocumentProjection(
      current.snapshot,
      `mod:${publisherId}.missing`,
      version,
      fetchBytes,
    )).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    expect(fetchBytes).not.toHaveBeenCalled();
  });
});
