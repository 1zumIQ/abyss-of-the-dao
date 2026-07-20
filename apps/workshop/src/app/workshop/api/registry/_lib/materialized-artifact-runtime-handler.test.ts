import { describe, expect, it, vi } from 'vitest';

import {
  registryArtifactDownloadApiPath,
  registryIndexWireSchemaV1,
  registrySnapshotDescriptorWireSchemaV1,
} from '@/modules/registry/domain';
import {
  MaterializedRegistryReadError,
  type MaterializedRegistrySnapshot,
} from '@/modules/registry/server';

import { WORKSHOP_REGISTRY_ARTIFACT_RESPONSE_HEADERS } from './contracts';
import { createWorkshopRegistryHeadHandler } from './head';
import {
  createWorkshopMaterializedRegistryArtifactHttpHandler,
} from './materialized-artifact-runtime-handler';

const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const availablePackageId = `mod:${publisherId}.available`;
const allYankedPackageId = `mod:${publisherId}.all_yanked`;
const withdrawnPackageId = `mod:${publisherId}.withdrawn`;
const missingPackageId = `mod:${publisherId}.missing`;
const availableRecordId = '018f0000-0000-7000-8000-000000000001';
const allYankedRecordId = '018f0000-0000-7000-8000-000000000002';
const sha = (character: string) => character.repeat(64);
const observedAt = Date.parse('2026-07-20T12:00:00.000Z');

function release(
  recordId: string,
  version: string,
  availability: 'available' | 'yanked',
) {
  const common = {
    version,
    displayName: `Release ${version}`,
    summary: `Summary ${version}`,
    publishedAt: '2026-07-20T00:00:00.000000Z',
    counts: {
      dependencies: 1,
      conflicts: 0,
      worldbookEntries: 1,
      characterEntries: 0,
      regexEntries: 0,
      styles: 0,
      assets: 0,
    },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    releaseDocument: {
      pathname: `packages/${recordId}/releases/${version}/release-document.json`,
      sha256: sha('a'),
      byteLength: 1_024,
      mediaType: 'application/json',
    },
    artifact: {
      sha256: sha('b'),
      byteLength: 2_048,
      mediaType: 'application/vnd.daoyuan.dymod+zip',
    },
  } as const;

  return availability === 'available'
    ? {
        ...common,
        availability,
        artifact: {
          ...common.artifact,
          pathname: `packages/${recordId}/releases/${version}/artifact.dymod`,
        },
      }
    : { ...common, availability };
}

function snapshot(): MaterializedRegistrySnapshot {
  const index = registryIndexWireSchemaV1.parse({
    schemaVersion: 1,
    cardManifests: [],
    packages: [
      {
        packageId: allYankedPackageId,
        type: 'mod',
        availability: 'available',
        publisher: {
          publisherId,
          currentDisplayName: 'Available publisher',
          currentAvatarUrl: null,
        },
        releases: [release(allYankedRecordId, '1.0.0', 'yanked')],
      },
      {
        packageId: availablePackageId,
        type: 'mod',
        availability: 'available',
        publisher: {
          publisherId,
          currentDisplayName: 'Available publisher',
          currentAvatarUrl: null,
        },
        releases: [
          release(availableRecordId, '2.0.0', 'yanked'),
          release(availableRecordId, '1.0.0', 'available'),
        ],
      },
      {
        packageId: withdrawnPackageId,
        availability: 'withdrawn',
        releases: [{
          version: '1.0.0',
          artifact: { sha256: sha('c') },
          dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
          conflicts: {},
        }],
      },
    ],
  });
  const indexSha256 = sha('d');
  const descriptor = registrySnapshotDescriptorWireSchemaV1.parse({
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '42',
    createdAt: '2026-07-20T00:00:00.000Z',
    expiresAt: '2026-07-27T00:00:00.000Z',
    contentBaseUrl: 'https://workshop-content.example/',
    indexPath: `workshop-static/registry/v1/indexes/${indexSha256}.json`,
    indexSha256,
    indexByteLength: 1,
    signature: {
      algorithm: 'Ed25519',
      keyId: 'preview-registry-v1',
      value: 'A'.repeat(86),
    },
  });
  return Object.freeze({ descriptor, index });
}

function request(packageId: string, version: string, method: 'GET' | 'HEAD') {
  return new Request(
    `https://daoyuan.example${registryArtifactDownloadApiPath(packageId, version)}`,
    { method },
  );
}

async function execute(
  packageId: string,
  version: string,
  method: 'GET' | 'HEAD',
) {
  const loadSnapshot = vi.fn(async () => snapshot());
  const get = createWorkshopMaterializedRegistryArtifactHttpHandler({
    environment,
    loadSnapshot,
    now: () => observedAt,
  });
  const response = method === 'GET'
    ? await get(request(packageId, version, method), Promise.resolve({
        packageId,
        version,
      }))
    : await createWorkshopRegistryHeadHandler(get)(
        request(packageId, version, method),
        Promise.resolve({ packageId, version }),
      );
  return { loadSnapshot, response };
}

const unavailableCases = [
  ['yanked', availablePackageId, '2.0.0'],
  ['all-yanked', allYankedPackageId, '1.0.0'],
  ['withdrawn', withdrawnPackageId, '1.0.0'],
  ['missing', missingPackageId, '1.0.0'],
] as const;

const unavailableRequestCases = unavailableCases.flatMap(
  ([state, packageId, version]) => (
    (['GET', 'HEAD'] as const).map((method) => (
      [state, method, packageId, version] as const
    ))
  ),
);

describe('materialized Registry artifact HTTP handler', () => {
  it.each(['GET', 'HEAD'] as const)(
    'redirects an available artifact for %s with compatibility headers only',
    async (method) => {
      const { loadSnapshot, response } = await execute(
        availablePackageId,
        '1.0.0',
        method,
      );

      expect(response.status).toBe(307);
      expect(response.headers.get('location')).toBe(
        `https://workshop-content.example/packages/${availableRecordId}`
        + '/releases/1.0.0/artifact.dymod',
      );
      expect(response.headers.get('content-length')).toBe('0');
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      expect(response.headers.get(
        WORKSHOP_REGISTRY_ARTIFACT_RESPONSE_HEADERS.sha256,
      )).toBe(sha('b'));
      expect(response.headers.get(
        WORKSHOP_REGISTRY_ARTIFACT_RESPONSE_HEADERS.byteLength,
      )).toBe('2048');
      expect(response.headers.get('content-type')).toBeNull();
      expect(response.headers.get('etag')).toBeNull();
      expect(response.headers.get('digest')).toBeNull();
      expect(response.headers.get('content-digest')).toBeNull();
      await expect(response.text()).resolves.toBe('');
      expect(loadSnapshot).toHaveBeenCalledOnce();
    },
  );

  it.each(unavailableRequestCases)(
    'returns 404 for a %s artifact on %s',
    async (_state, method, packageId, version) => {
      const legacyNeonArtifactRead = vi.fn();
      const releaseDocumentRead = vi.fn();
      const artifactBlobRead = vi.fn();

      const { loadSnapshot, response } = await execute(
        packageId,
        version,
        method,
      );
      expect(response.status).toBe(404);
      expect(response.headers.get('location')).toBeNull();
      expect(loadSnapshot).toHaveBeenCalledOnce();
      expect(legacyNeonArtifactRead).not.toHaveBeenCalled();
      expect(releaseDocumentRead).not.toHaveBeenCalled();
      expect(artifactBlobRead).not.toHaveBeenCalled();
    },
  );

  it.each(['GET', 'HEAD'] as const)(
    'maps an unavailable Registry to 503 for %s without a legacy fallback',
    async (method) => {
      const loadSnapshot = vi.fn(async (): Promise<MaterializedRegistrySnapshot> => {
        throw new MaterializedRegistryReadError();
      });
      const legacyNeonArtifactRead = vi.fn();
      const get = createWorkshopMaterializedRegistryArtifactHttpHandler({
        environment,
        loadSnapshot,
        now: () => observedAt,
      });
      const handler = method === 'GET'
        ? get
        : createWorkshopRegistryHeadHandler(get);
      const response = await handler(
        request(availablePackageId, '1.0.0', method),
        Promise.resolve({ packageId: availablePackageId, version: '1.0.0' }),
      );

      expect(response.status).toBe(503);
      expect(response.headers.get('location')).toBeNull();
      expect(await response.text()).not.toContain('Materialized Registry');
      expect(loadSnapshot).toHaveBeenCalledOnce();
      expect(legacyNeonArtifactRead).not.toHaveBeenCalled();
    },
  );

  it.each(['GET', 'HEAD'] as const)(
    'maps an expired Registry to 503 for %s instead of issuing an install redirect',
    async (method) => {
      const loadSnapshot = vi.fn(async () => snapshot());
      const get = createWorkshopMaterializedRegistryArtifactHttpHandler({
        environment,
        loadSnapshot,
        now: () => Date.parse('2026-07-27T00:00:00.000Z'),
      });
      const handler = method === 'GET'
        ? get
        : createWorkshopRegistryHeadHandler(get);
      const response = await handler(
        request(availablePackageId, '1.0.0', method),
        Promise.resolve({ packageId: availablePackageId, version: '1.0.0' }),
      );

      expect(response.status).toBe(503);
      expect(response.headers.get('location')).toBeNull();
      expect(loadSnapshot).toHaveBeenCalledOnce();
    },
  );
});
