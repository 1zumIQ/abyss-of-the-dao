import { describe, expect, it } from 'vitest';

import { releaseDocumentWireSchemaV1 } from './release-document';
import {
  consumerReleaseContentCodec,
  projectConsumerReleaseContent,
} from './release-document-presentation';
import { registryAvailablePackageSchemaV1 } from './snapshot-index';

const packageId = 'dlc:daoyuan.presentation';
const packageRecordId = '018f0000-0000-7000-8000-000000000001';
const version = '1.0.0';
const contentBaseUrl = 'https://workshop-content.example/';
const artifactSha256 = 'a'.repeat(64);

const entryId = (ordinal: number) => (
  `entry_018f0000-0000-7000-8000-${String(ordinal).padStart(12, '0')}`
);
const assetId = (ordinal: number) => (
  `asset_018f0000-0000-7000-8000-${String(ordinal).padStart(12, '0')}`
);
const assetSha = (ordinal: number) => ordinal.toString(16).padStart(64, '0');

function fixture(availability: 'available' | 'yanked' = 'available') {
  const entryIds = Array.from({ length: 81 }, (_, index) => entryId(index + 10));
  const assets = Object.fromEntries(Array.from({ length: 51 }, (_, index) => {
    const ordinal = index + 10;
    const sha256 = assetSha(ordinal);
    return [assetId(ordinal), {
      label: `Asset ${ordinal}`,
      path: `assets/image-${ordinal}.webp`,
      pathname:
        `packages/${packageRecordId}/releases/${version}/assets/${sha256}.webp`,
      normalizerVersion: 'sharp-static-webp-v1',
      blobId: `sha256:${sha256}`,
      sha256,
      byteLength: 128,
      mediaType: 'image/webp',
      width: 64,
      height: 96,
    }];
  }));
  const dependencies = Object.fromEntries([
    ['daoyuan.core', '>=5.2.0 <6.0.0'],
    ...Array.from({ length: 50 }, (_, index) => [
      `dlc:daoyuan.dependency_${String(index).padStart(2, '0')}`,
      '^1.0.0',
    ]),
  ]);
  const document = releaseDocumentWireSchemaV1.parse({
    schemaVersion: 1,
    package: {
      type: 'dlc',
      id: packageId,
      name: 'daoyuan.presentation',
      version,
      displayName: 'Presentation release',
    },
    summary: 'Bounded consumer presentation',
    artifact: {
      sha256: artifactSha256,
      byteLength: 2_048,
      mediaType: 'application/vnd.daoyuan.dymod+zip',
    },
    dependencies,
    conflicts: {},
    entries: Object.fromEntries(entryIds.map((currentEntryId) => [
      currentEntryId,
      {
        type: 'regex',
        defaultEnabled: true,
        content: {
          id: '00000000-0000-4000-8000-000000000001',
          scriptName: 'Presentation release',
          disabled: false,
          runOnEdit: false,
          findRegex: 'presentation',
          trimStrings: [],
          replaceString: 'bounded',
          placement: [1],
          substituteRegex: 0,
          minDepth: null,
          maxDepth: null,
          markdownOnly: false,
          promptOnly: false,
        },
      },
    ])),
    ordering: {
      worldbookOrder: [],
      regexOrder: entryIds,
      styleOrder: [],
    },
    readme: ['Complete introduction', '界'.repeat(70_000), 'Private tail'].join('\n\n'),
    styles: {},
    assets,
  });
  const commonRelease = {
    version,
    availability,
    displayName: document.package.displayName,
    summary: document.summary,
    publishedAt: '2026-07-20T00:00:00.000000Z',
    counts: {
      dependencies: Object.keys(document.dependencies).length,
      conflicts: 0,
      worldbookEntries: 0,
      characterEntries: 0,
      regexEntries: entryIds.length,
      styles: 0,
      assets: Object.keys(assets).length,
    },
    dependencies,
    conflicts: {},
    artifact: document.artifact,
    releaseDocument: {
      pathname: `packages/${packageRecordId}/releases/${version}/release-document.json`,
      sha256: 'b'.repeat(64),
      byteLength: 1_024,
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
  const workshopPackage = registryAvailablePackageSchemaV1.parse({
    packageId,
    type: 'dlc',
    availability: 'available',
    publisher: null,
    releases: [release],
  });
  return { document, workshopPackage };
}

function collectKeys(input: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(input)) {
    input.forEach((value) => collectKeys(value, keys));
    return keys;
  }
  if (typeof input !== 'object' || input === null) return keys;
  Object.entries(input).forEach(([key, value]) => {
    keys.add(key);
    collectKeys(value, keys);
  });
  return keys;
}

describe('consumer ReleaseDocument presentation', () => {
  it('cross-checks one exact release and returns only bounded presentation fields', () => {
    const current = fixture();
    const projection = projectConsumerReleaseContent(
      contentBaseUrl,
      current.workshopPackage,
      version,
      current.document,
    );

    expect(projection.readme).toMatchObject({
      preview: 'Complete introduction',
      truncated: true,
    });
    expect(projection.entries).toMatchObject({ totalCount: 81, truncated: true });
    expect(projection.entries.items).toHaveLength(80);
    expect(projection.assets).toMatchObject({ totalCount: 51, truncated: true });
    expect(projection.assets.items).toHaveLength(50);
    expect(projection.relations).toMatchObject({ totalCount: 51, truncated: true });
    expect(
      projection.relations.dependencies.length + projection.relations.conflicts.length,
    ).toBe(50);

    const keys = collectKeys(consumerReleaseContentCodec.encode(projection));
    expect(keys).not.toContain('releaseDocument');
    expect(keys).not.toContain('pathname');
    expect(keys).not.toContain('rawUrl');
    expect(keys).not.toContain('completeArtifactUrl');
    expect(keys).not.toContain('signingKeyId');
    expect(keys).not.toContain('provider');
  });

  it('keeps yanked content readable without creating any install field', () => {
    const current = fixture('yanked');
    const projection = projectConsumerReleaseContent(
      contentBaseUrl,
      current.workshopPackage,
      version,
      current.document,
    );

    expect(projection.availability).toBe('yanked');
    expect(collectKeys(projection)).not.toContain('downloadUrl');
  });

  it('fails closed on duplicated Index fact drift and unknown future views', () => {
    const current = fixture();
    const drifted = registryAvailablePackageSchemaV1.parse({
      ...current.workshopPackage,
      releases: [{
        ...current.workshopPackage.releases[0],
        dependencies: {
          ...current.workshopPackage.releases[0].dependencies,
          'daoyuan.core': '^9.0.0',
        },
      }],
    });

    expect(() => projectConsumerReleaseContent(
      contentBaseUrl,
      drifted,
      version,
      current.document,
    )).toThrow();

    const projection = projectConsumerReleaseContent(
      contentBaseUrl,
      current.workshopPackage,
      version,
      current.document,
    );
    const encoded = consumerReleaseContentCodec.encode(projection);
    expect(consumerReleaseContentCodec.decode(encoded).data).toEqual(projection);
    expect(consumerReleaseContentCodec.decode({
      schemaVersion: 1,
      data: { ...projection, optionalFutureField: 'ignored' },
    }).data).toEqual(projection);
    expect(() => consumerReleaseContentCodec.decode({
      schemaVersion: 2,
      data: projection,
    })).toThrow();

    const excessiveAstPreview = 'block\n\n'.repeat(3_000);
    expect(() => consumerReleaseContentCodec.decode({
      schemaVersion: 1,
      data: {
        ...projection,
        readme: {
          ...projection.readme,
          preview: excessiveAstPreview,
          totalByteLength: new TextEncoder().encode(excessiveAstPreview).byteLength,
          truncated: false,
        },
      },
    })).toThrow();
  });
});
