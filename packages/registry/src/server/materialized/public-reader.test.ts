import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import * as Effect from 'effect/Effect';
import { describe, expect, it, vi } from 'vitest';

import {
  identifyReleaseDocument,
  releaseDocumentWireSchemaV1,
  releaseDocumentWireSchemaV2,
  releaseDocumentWireSchemaV3,
  type ReleaseDocument,
  type ReleaseDocumentWireV1,
} from '@daoyuan/domain/registry/release-document';
import {
  packageListQueryCodec,
} from '@daoyuan/registry/domain/contracts';
import { decodeRegistryIndexWire, type RegistryIndex } from '@daoyuan/domain/registry/snapshot';
import { REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS, registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import {
  createMaterializedRegistryPublicReader,
} from './public-reader';
import { MaterializedReleaseDocumentReadError } from './release-document';
import type { MaterializedRegistryByteFetcher, MaterializedRegistrySnapshot, MaterializedReleaseDocumentEvidence } from './registry-reader';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.public_reader`;
const withdrawnPackageId = `mod:${publisherId}.withdrawn`;
const packageRecordId = '018f0000-0000-7000-8000-000000000001';
const entryId = 'entry_018f0000-0000-7000-8000-000000000002';
const assetId = 'asset_018f0000-0000-7000-8000-000000000003';
const contentBaseUrl = 'https://workshop-content.example/';
const sha = (character: string) => character.repeat(64);

function document(version: string, label: string): ReleaseDocumentWireV1 {
  const assetSha256 = version === '2.0.0' ? sha('a') : sha('b');
  return releaseDocumentWireSchemaV1.parse({
    schemaVersion: 1,
    package: {
      type: 'mod',
      id: packageId,
      name: `${publisherId}.public_reader`,
      version,
      displayName: `${label} release`,
      publisherId,
    },
    summary: `${label} materialized summary`,
    tags: ['story'],
    artifact: {
      sha256: version === '2.0.0' ? sha('c') : sha('d'),
      byteLength: version === '2.0.0' ? 4_096 : 2_048,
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
          scriptName: `${label} release`,
          disabled: false,
          runOnEdit: false,
          findRegex: label,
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
    readme: `# ${label}\n\nVerified README.`,
    styles: {},
    assets: {
      [assetId]: {
        label: `${label} cover`,
        path: 'assets/cover.webp',
        pathname:
          `packages/${packageRecordId}/releases/${version}`
          + `/assets/${assetSha256}.webp`,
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
}

async function release(
  current: ReleaseDocumentWireV1,
  availability: 'available' | 'yanked',
) {
  const identity = await identifyReleaseDocument(current);
  const version = current.package.version;
  const common = {
    version,
    availability,
    displayName: current.package.displayName,
    summary: current.summary,
    tags: current.tags,
    publishedAt: version === '2.0.0'
      ? '2026-07-20T02:00:00.000Z'
      : '2026-07-19T02:00:00.000Z',
    counts: {
      dependencies: 1,
      conflicts: 0,
      worldbookEntries: 0,
      characterEntries: 0,
      regexEntries: 1,
      styles: 0,
      assets: 1,
    },
    dependencies: current.dependencies,
    conflicts: current.conflicts,
    releaseDocument: {
      pathname:
        `packages/${packageRecordId}/releases/${version}/release-document.json`,
      sha256: identity.sha256,
      byteLength: identity.byteLength,
      mediaType: 'application/json',
    },
    artifact: current.artifact,
    thumbnail: {
      pathname: `packages/${packageRecordId}/releases/${version}/assets/${'c'.repeat(64)}.webp`,
      sha256: 'c'.repeat(64),
      byteLength: 512,
      mediaType: 'image/webp',
      width: 16,
      height: 9,
      blurDataURL: 'data:image/webp;base64,AAAA',
    },
  } as const;
  return {
    projection: common,
    identity,
  } as const;
}

async function fixture(input: Readonly<{
  allYanked?: boolean;
  withdrawn?: boolean;
}> = {}) {
  const currentDocument = document('2.0.0', 'Historical');
  const stableDocument = document('1.0.0', 'Stable');
  const [current, stable] = await Promise.all([
    release(currentDocument, 'yanked'),
    release(stableDocument, input.allYanked ? 'yanked' : 'available'),
  ]);
  const packages = input.withdrawn
    ? [{
        packageId: withdrawnPackageId,
        availability: 'withdrawn' as const,
        releases: [{
          version: '1.0.0',
          artifact: { sha256: stableDocument.artifact.sha256 },
          dependencies: stableDocument.dependencies,
          conflicts: stableDocument.conflicts,
        }],
      }]
    : [{
        packageId,
        type: 'mod' as const,
        availability: 'available' as const,
        publisher: {
          publisherId,
          currentDisplayName: 'Materialized publisher',
          currentAvatarUrl: null,
        },
        releases: [current.projection, stable.projection],
      }];
  const index = decodeRegistryIndexWire({
    schemaVersion: 1,
    cardManifests: [],
    packages,
  });
  const indexSha256 = sha('e');
  const createdAt = Date.now();
  const descriptor = registrySnapshotDescriptorWireSchemaV1.parse({
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '42',
    createdAt: new Date(createdAt).toISOString(),
    expiresAt: new Date(createdAt + REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS).toISOString(),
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
  const snapshot = Object.freeze({ descriptor, index }) satisfies MaterializedRegistrySnapshot;
  const bytesByUrl = new Map([
    [
      `${contentBaseUrl}${current.projection.releaseDocument.pathname}`,
      current.identity.bytes,
    ],
    [
      `${contentBaseUrl}${stable.projection.releaseDocument.pathname}`,
      stable.identity.bytes,
    ],
  ]);
  return { snapshot, bytesByUrl } as const;
}

function reader(
  snapshot: MaterializedRegistrySnapshot,
  fetchReleaseDocumentBytes: MaterializedRegistryByteFetcher,
  releaseDocuments = noReleaseDocuments,
) {
  return createMaterializedRegistryPublicReader({
    loadSnapshot: async () => snapshot,
    fetchReleaseDocumentBytes,
    releaseDocuments,
  });
}

/** Keeps nothing: every read verifies the document it fetches. */
const noReleaseDocuments: MaterializedReleaseDocumentEvidence = { reuse: (_snapshot, _release, verify) => verify };

/** Keeps each document verified under one generation, as the snapshot reader does. */
function keptReleaseDocuments(): MaterializedReleaseDocumentEvidence {
  const kept = new Map<string, ReleaseDocument>();
  return {
    reuse: (snapshot, release, verify) => {
      const key = `${snapshot.descriptor.generation}:${release.packageId}@${release.version}`;
      const document = kept.get(key);
      return document
        ? Effect.succeed(document)
        : Effect.tap(verify, (verified) => Effect.sync(() => { kept.set(key, verified); }));
    },
  };
}

function fetchFrom(
  bytesByUrl: ReadonlyMap<string, Uint8Array>,
): MaterializedRegistryByteFetcher {
  return async (url, options) => {
    const bytes = bytesByUrl.get(url);
    if (bytes === undefined || bytes.byteLength !== options.expectedByteLength) {
      throw new TypeError('fixture object identity mismatch');
    }
    return bytes;
  };
}

describe('materialized Registry public reader', () => {
  it('serves available discovery and full RD-backed sections without Neon facts', async () => {
    const current = await fixture();
    const registry = reader(current.snapshot, fetchFrom(current.bytesByUrl));

    await expect(registry.listPackages(packageListQueryCodec.encode({
      query: null,
      type: 'all',
      tag: null,
      cursor: null,
      limit: 30,
    }))).resolves.toMatchObject({
      items: [{ packageId, latestRelease: { version: '1.0.0' } }],
    });
    await expect(registry.getLatestPackage({ packageId })).resolves.toMatchObject({
      packageId,
      latestRelease: {
        version: '1.0.0',
        availability: 'available',
        hasReadme: true,
        thumbnail: { url: expect.stringMatching(/^https:.+\/releases\/1\.0\.0\/assets\/c+\.webp$/u), width: 16, height: 9 },
        artifact: { downloadUrl: `/workshop/api/registry/packages/${encodeURIComponent(packageId)}/releases/1.0.0/artifact` },
      },
    });
    await expect(registry.getReleaseHistory({ packageId })).resolves.toMatchObject({
      releases: [
        { version: '2.0.0', availability: 'yanked' },
        { version: '1.0.0', availability: 'available' },
      ],
    });
    await expect(registry.getReleaseReadme({
      packageId,
      version: '1.0.0',
    })).resolves.toMatchObject({ preview: '# Stable\n\nVerified README.' });
    await expect(registry.getReleaseReadmeSource({
      packageId,
      version: '1.0.0',
    })).resolves.toMatchObject({ readme: '# Stable\n\nVerified README.' });
    await expect(registry.getReleaseEntries({
      packageId,
      version: '1.0.0',
    })).resolves.toMatchObject({ entries: [{ entryId, ordinal: 0 }] });
    await expect(registry.getReleaseAssets({
      packageId,
      version: '1.0.0',
    })).resolves.toMatchObject({
      assets: [{ assetId, url: expect.stringMatching(/^https:/u) }],
    });
    await expect(registry.getReleaseRelations({
      packageId,
      version: '1.0.0',
    })).resolves.toMatchObject({
      availability: 'available',
      completeArtifactUrl: `/workshop/api/registry/packages/${encodeURIComponent(packageId)}/releases/1.0.0/artifact`,
    });
  });

  it('reads one release once for all of its sections', async () => {
    const current = await fixture();
    const fetchBytes = vi.fn(fetchFrom(current.bytesByUrl));
    const registry = reader(current.snapshot, fetchBytes, keptReleaseDocuments());
    const input = { packageId, version: '1.0.0' };

    await registry.getLatestPackage(input);
    await expect(registry.getReleaseBrowse(input, { kind: 'overview' })).resolves.toMatchObject({
      data: { ...input, view: { kind: 'overview', projection: { readme: { preview: '# Stable\n\nVerified README.' } } } },
    });
    await registry.getReleaseBrowse(input, { kind: 'search', offset: 0 });
    await registry.getReleaseReadme(input);
    await registry.getReleaseEntries(input);
    await registry.getReleaseAssets(input);
    await expect(registry.getReleaseRelations(input)).resolves.toMatchObject({ availability: 'available' });

    expect(fetchBytes).toHaveBeenCalledOnce();
  });

  it('projects pure-preset overview counts and a legal empty runtime inventory', async () => {
    const current = await fixture();
    const presetDocument = releaseDocumentWireSchemaV2.parse({
      ...document('1.0.0', 'Presets'),
      schemaVersion: 2,
      dependencies: {},
      entries: {},
      assets: {},
      readme: null,
      openingPresets: {
        [entryId]: { displayName: 'Opening', scope: 'partial', values: { protagonist: { name: 'Snow' } } },
      },
      ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [], openingPresetOrder: [entryId] },
    });
    const identity = await identifyReleaseDocument(presetDocument);
    const index: RegistryIndex = {
      ...current.snapshot.index,
      packages: current.snapshot.index.packages.map((workshopPackage) => workshopPackage.availability === 'withdrawn' ? workshopPackage : ({
        ...workshopPackage,
        releases: workshopPackage.releases.map((release) => release.version !== '1.0.0'
          ? release
          : {
              ...release,
              displayName: presetDocument.package.displayName,
              summary: presetDocument.summary,
              dependencies: {},
              counts: {
                dependencies: 0, conflicts: 0, worldbookEntries: 0, characterEntries: 0,
                regexEntries: 0, scriptEntries: 0, styles: 0, assets: 0, openingPresets: 1,
              },
              releaseDocument: {
                pathname: `packages/${packageRecordId}/releases/1.0.0/release-document.json`,
                sha256: identity.sha256,
                byteLength: identity.byteLength,
                mediaType: 'application/json' as const,
              },
            }),
      })),
    };
    current.bytesByUrl.set(
      `${contentBaseUrl}packages/${packageRecordId}/releases/1.0.0/release-document.json`,
      identity.bytes,
    );
    const registry = reader({ ...current.snapshot, index }, fetchFrom(current.bytesByUrl));
    await expect(registry.getExactRelease({ packageId, version: '1.0.0' })).resolves.toMatchObject({
      contentCounts: { worldbook: 0, character: 0, regex: 0, script: 0, assets: 0, openingPresets: 1 },
      relationCounts: { dependencies: 0, conflicts: 0 },
    });
    await expect(registry.getReleaseEntries({ packageId, version: '1.0.0' })).resolves.toEqual({
      packageId, version: '1.0.0', contentVersion: dymodTestContentVersion, entries: [],
    });
  });

  it('counts and lists script entries after Regex entries in v3 projections', async () => {
    const current = await fixture();
    const scriptEntryId = 'entry_018f0000-0000-7000-8000-000000000009';
    const scriptDocument = releaseDocumentWireSchemaV3.parse({
      ...document('1.0.0', 'Scripts'),
      schemaVersion: 3,
      contentVersion: 2,
      entries: {
        ...document('1.0.0', 'Scripts').entries,
        [scriptEntryId]: {
          type: 'script',
          defaultEnabled: false,
          content: {
            name: 'Round counter',
            enabled: false,
            content: 'export const rounds = 0;',
            info: '',
            button: { enabled: true, buttons: [] },
            data: {},
            export_with: { data: true, button: true },
          },
        },
      },
      openingPresets: {},
      ordering: {
        worldbookOrder: [], regexOrder: [entryId], styleOrder: [], openingPresetOrder: [], scriptOrder: [scriptEntryId],
      },
    });
    const identity = await identifyReleaseDocument(scriptDocument);
    const index: RegistryIndex = {
      ...current.snapshot.index,
      packages: current.snapshot.index.packages.map((workshopPackage) => workshopPackage.availability === 'withdrawn' ? workshopPackage : ({
        ...workshopPackage,
        releases: workshopPackage.releases.map((release) => release.version !== '1.0.0'
          ? release
          : {
              ...release,
              displayName: scriptDocument.package.displayName,
              summary: scriptDocument.summary,
              counts: { ...release.counts, regexEntries: 1, scriptEntries: 1 },
              releaseDocument: {
                pathname: `packages/${packageRecordId}/releases/1.0.0/release-document.json`,
                sha256: identity.sha256,
                byteLength: identity.byteLength,
                mediaType: 'application/json' as const,
              },
            }),
      })),
    };
    current.bytesByUrl.set(
      `${contentBaseUrl}packages/${packageRecordId}/releases/1.0.0/release-document.json`,
      identity.bytes,
    );
    const registry = reader({ ...current.snapshot, index }, fetchFrom(current.bytesByUrl));
    await expect(registry.getExactRelease({ packageId, version: '1.0.0' })).resolves.toMatchObject({
      contentCounts: { worldbook: 0, character: 0, regex: 1, script: 1 },
    });
    await expect(registry.getReleaseEntries({ packageId, version: '1.0.0' })).resolves.toEqual({
      packageId,
      version: '1.0.0',
      contentVersion: dymodTestContentVersion,
      entries: [
        { entryId, kind: 'regex', operation: 'add', ordinal: 0, defaultEnabled: true },
        { entryId: scriptEntryId, kind: 'script', operation: 'add', ordinal: 0, defaultEnabled: false },
      ],
    });
  });

  it('lists replacements after additions and marks a release that conflicts with a card component', async () => {
    const current = await fixture();
    const replacementId = 'entry_018f0000-0000-7000-8000-00000000000a';
    const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.status_bar' };
    const patch = [{ op: 'replace', path: '/findRegex', value: 'status' }];
    const base = document('1.0.0', 'Patches');
    const patchDocument = releaseDocumentWireSchemaV3.parse({
      ...base,
      schemaVersion: 3,
      contentVersion: 4,
      dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0', 'daoyuan.realm.xuantian': '^5.5.0' },
      conflicts: { 'daoyuan.realm.immortal': '<5.4.0' },
      entries: {
        [entryId]: { ...base.entries[entryId], operation: 'add' },
        [replacementId]: { type: 'regex', operation: 'replace', target, patch },
      },
      openingPresets: {},
      ordering: {
        worldbookOrder: [], regexOrder: [entryId], styleOrder: [], openingPresetOrder: [], scriptOrder: [],
      },
    });
    const identity = await identifyReleaseDocument(patchDocument);
    const index: RegistryIndex = {
      ...current.snapshot.index,
      packages: current.snapshot.index.packages.map((workshopPackage) => workshopPackage.availability === 'withdrawn' ? workshopPackage : ({
        ...workshopPackage,
        releases: workshopPackage.releases.map((release) => release.version !== '1.0.0'
          ? release
          : {
              ...release,
              displayName: patchDocument.package.displayName,
              summary: patchDocument.summary,
              dependencies: patchDocument.dependencies,
              conflicts: patchDocument.conflicts,
              counts: { ...release.counts, dependencies: 2, conflicts: 1, regexEntries: 2 },
              releaseDocument: {
                pathname: `packages/${packageRecordId}/releases/1.0.0/release-document.json`,
                sha256: identity.sha256,
                byteLength: identity.byteLength,
                mediaType: 'application/json' as const,
              },
            }),
      })),
    };
    current.bytesByUrl.set(
      `${contentBaseUrl}packages/${packageRecordId}/releases/1.0.0/release-document.json`,
      identity.bytes,
    );
    const registry = reader({ ...current.snapshot, index }, fetchFrom(current.bytesByUrl));
    await expect(registry.getExactRelease({ packageId, version: '1.0.0' })).resolves.toMatchObject({
      contentCounts: { regex: 2 },
      ineligibleComponentIds: ['daoyuan.realm.immortal'],
    });
    await expect(registry.getReleaseEntries({ packageId, version: '1.0.0' })).resolves.toEqual({
      packageId,
      version: '1.0.0',
      contentVersion: dymodTestContentVersion,
      entries: [
        { entryId, kind: 'regex', operation: 'add', ordinal: 0, defaultEnabled: true },
        { entryId: replacementId, kind: 'regex', operation: 'replace', target },
      ],
    });
    await expect(registry.getReleaseRelations({ packageId, version: '1.0.0' })).resolves.toMatchObject({
      dependencies: [
        { targetId: 'daoyuan.core', range: '>=5.2.0 <6.0.0', interpretedTargetId: null },
        { targetId: 'daoyuan.realm.xuantian', range: '^5.5.0', interpretedTargetId: 'daoyuan.core' },
      ],
      conflicts: [{ targetId: 'daoyuan.realm.immortal', range: '<5.4.0', interpretedTargetId: null }],
      ineligibleComponentIds: ['daoyuan.realm.immortal'],
    });
  });

  it('keeps yanked history readable while removing every install locator', async () => {
    const current = await fixture();
    const registry = reader(current.snapshot, fetchFrom(current.bytesByUrl));

    await expect(registry.getExactRelease({
      packageId,
      version: '2.0.0',
    })).resolves.toMatchObject({
      availability: 'yanked',
      artifact: { downloadUrl: null },
    });
    await expect(registry.getReleaseReadme({
      packageId,
      version: '2.0.0',
    })).resolves.toMatchObject({ preview: '# Historical\n\nVerified README.' });
    await expect(registry.getReleaseReadmeSource({
      packageId,
      version: '2.0.0',
    })).resolves.toMatchObject({ readme: '# Historical\n\nVerified README.' });
    await expect(registry.getReleaseEntries({
      packageId,
      version: '2.0.0',
    })).resolves.toMatchObject({ entries: [{ entryId, ordinal: 0 }] });
    await expect(registry.getReleaseAssets({
      packageId,
      version: '2.0.0',
    })).resolves.toMatchObject({
      assets: [{ assetId, url: expect.stringMatching(/^https:/u) }],
    });
    await expect(registry.getReleaseRelations({
      packageId,
      version: '2.0.0',
    })).resolves.toMatchObject({
      availability: 'yanked',
      completeArtifactUrl: null,
    });
  });

  it('keeps an all-yanked package addressable with no latest release', async () => {
    const current = await fixture({ allYanked: true });
    const registry = reader(current.snapshot, fetchFrom(current.bytesByUrl));

    await expect(registry.getLatestPackage({ packageId })).resolves.toEqual({
      packageId,
      type: 'mod',
      publisher: {
        publisherId,
        currentDisplayName: 'Materialized publisher',
        currentAvatarUrl: null,
      },
      latestRelease: null,
    });
    await expect(registry.getExactRelease({
      packageId,
      version: '1.0.0',
    })).resolves.toMatchObject({ availability: 'yanked' });
  });

  it('treats withdrawn packages as 404-compatible before fetching any RD', async () => {
    const current = await fixture({ withdrawn: true });
    const fetchReleaseDocumentBytes = vi.fn<MaterializedRegistryByteFetcher>();
    const registry = reader(current.snapshot, fetchReleaseDocumentBytes);

    await expect(registry.getLatestPackage({ packageId: withdrawnPackageId }))
      .rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    await expect(registry.getReleaseHistory({ packageId: withdrawnPackageId }))
      .rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    await expect(registry.getExactRelease({
      packageId: withdrawnPackageId,
      version: '1.0.0',
    })).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    await expect(registry.getReleaseReadme({
      packageId: withdrawnPackageId,
      version: '1.0.0',
    })).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    await expect(registry.getReleaseReadmeSource({
      packageId: withdrawnPackageId,
      version: '1.0.0',
    })).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    await expect(registry.getReleaseEntries({
      packageId: withdrawnPackageId,
      version: '1.0.0',
    })).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    await expect(registry.getReleaseAssets({
      packageId: withdrawnPackageId,
      version: '1.0.0',
    })).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    await expect(registry.getReleaseRelations({
      packageId: withdrawnPackageId,
      version: '1.0.0',
    })).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    expect(fetchReleaseDocumentBytes).not.toHaveBeenCalled();
  });

  it('pins each response to one generation and fails closed on RD hash or length drift', async () => {
    const current = await fixture();
    const loadSnapshot = vi.fn(async () => current.snapshot);
    const fetchReleaseDocumentBytes = vi.fn(fetchFrom(current.bytesByUrl));
    const registry = createMaterializedRegistryPublicReader({
      loadSnapshot,
      fetchReleaseDocumentBytes,
      releaseDocuments: noReleaseDocuments,
    });

    await expect(registry.getExactRelease({
      packageId,
      version: '1.0.0',
    })).resolves.toMatchObject({ version: '1.0.0' });
    expect(loadSnapshot).toHaveBeenCalledOnce();
    expect(fetchReleaseDocumentBytes).toHaveBeenCalledOnce();

    const stableUrl = [...current.bytesByUrl.keys()]
      .find((url) => url.includes('/1.0.0/'))!;
    const stableBytes = current.bytesByUrl.get(stableUrl)!;
    const corrupted = Uint8Array.from(stableBytes);
    corrupted[corrupted.byteLength - 1] ^= 1;
    const corruptReader = reader(current.snapshot, async () => corrupted);
    await expect(corruptReader.getExactRelease({
      packageId,
      version: '1.0.0',
    })).rejects.toEqual(new MaterializedReleaseDocumentReadError());

    const shortReader = reader(current.snapshot, async (_url, options) => {
      expect(options.expectedByteLength).toBe(stableBytes.byteLength);
      return stableBytes.slice(0, -1);
    });
    await expect(shortReader.getExactRelease({
      packageId,
      version: '1.0.0',
    })).rejects.toEqual(new MaterializedReleaseDocumentReadError());
  });
});
