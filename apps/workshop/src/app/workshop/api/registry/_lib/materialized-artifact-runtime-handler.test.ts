import { registryArtifactDownloadApiPath } from '@daoyuan/domain/registry/artifact-download';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { describe, expect, it, vi } from 'vitest';

import {
  artifactDownloadCapabilityResponseCodec,
} from '@daoyuan/domain/registry/artifact-download';
import { decodeRegistryIndexWire } from '@daoyuan/domain/registry/snapshot';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';

import {
  MaterializedRegistryReadError,
  type MaterializedRegistrySnapshot,
} from '@daoyuan/registry/server/materialized/registry-reader';

import {
  createArtifactHttpHandlers,
} from './materialized-artifact-runtime-handler';
import { PrivateArtifactFactError } from '@daoyuan/registry/server/artifact-download-runtime';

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
const artifactPathname =
  `packages/${availableRecordId}/releases/1.0.0/artifact.dymod`;
const capabilityUrl =
  `https://private-workshop-store.example/${artifactPathname}?token=secret`;

function release(
  recordId: string,
  version: string,
  availability: 'available' | 'yanked',
) {
  return {
    version,
    availability,
    displayName: `Release ${version}`,
    summary: `Summary ${version}`,
    tags: ['story'],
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
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
    thumbnail: null,
  } as const;
}

function snapshot(): MaterializedRegistrySnapshot {
  const index = decodeRegistryIndexWire({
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

function createFixture(overrides: Readonly<{
  authenticate?: () => Promise<
    | Readonly<{
      kind: 'authenticated';
      principal: Readonly<{ subject: string; identifier: string; transport: 'cookie' }>;
    }>
    | Readonly<{ kind: 'unauthenticated' }>
  >;
  loadSnapshot?: () => Promise<MaterializedRegistrySnapshot>;
  count?: () => Promise<void>;
}> = {}) {
  const loadSnapshot = vi.fn(overrides.loadSnapshot ?? (async () => snapshot()));
  const loadPrivateFact = vi.fn(async (input: Readonly<{
    packageId: string;
    version: string;
  }>) => {
    if (input.packageId !== availablePackageId || input.version !== '1.0.0') throw new PrivateArtifactFactError('record_missing');
    return {
      packageRecordId: availableRecordId,
      packageId: availablePackageId,
      version: '1.0.0',
      environment: 'preview' as const,
      storeIdentity: 'workshop-preview-blob-private' as const,
      pathname: artifactPathname,
      etag: 'artifact-etag',
      artifact: {
        sha256: sha('b'),
        byteLength: 2_048,
        mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
      },
      signingKeyId: 'workshop-preview-v1',
    };
  });
  const authenticate = vi.fn(overrides.authenticate ?? (async () => ({
    kind: 'authenticated' as const,
    principal: {
      subject: sha('f'),
      identifier: sha('e'),
      transport: 'cookie' as const,
    },
  })));
  const admitSiteRequest = vi.fn<typeof import('@/platform/providers/site-rate-limit').admitWorkshopSiteRequest>(
    async () => ({ allowed: true }),
  );
  const counts = {
    record: vi.fn(overrides.count ?? (async () => undefined)),
    readSnapshot: vi.fn(),
  };
  const signer = vi.fn(async () => ({
    url: capabilityUrl,
    validUntil: new Date(observedAt + 300_000).toISOString(),
  }));
  const handlers = createArtifactHttpHandlers({
    environment,
    loadSnapshot,
    loadPrivateFact,
    authenticate,
    admitSiteRequest,
    counts,
    signer,
    now: () => observedAt,
  });
  return {
    authenticate,
    counts,
    handlers,
    admitSiteRequest,
    loadPrivateFact,
    loadSnapshot,
    signer,
  };
}

const unavailableCases = [
  ['yanked', availablePackageId, '2.0.0'],
  ['all-yanked', allYankedPackageId, '1.0.0'],
  ['withdrawn', withdrawnPackageId, '1.0.0'],
  ['missing', missingPackageId, '1.0.0'],
] as const;

describe('materialized Registry private artifact HTTP handlers', () => {
  it('returns a decoded GET capability without redirecting or leaking provider identity', async () => {
    const fixture = createFixture();
    const response = await fixture.handlers.GET(
      request(availablePackageId, '1.0.0', 'GET'),
      Promise.resolve({ packageId: availablePackageId, version: '1.0.0' }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    const envelope = artifactDownloadCapabilityResponseCodec.decode(
      await response.json(),
    );
    expect(envelope.data).toEqual({
      packageId: availablePackageId,
      version: '1.0.0',
      artifact: {
        sha256: sha('b'),
        byteLength: 2_048,
        mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
      },
      signingKeyId: 'workshop-preview-v1',
      download: {
        url: capabilityUrl,
        validUntil: new Date(observedAt + 300_000).toISOString(),
      },
    });
    expect(fixture.signer).toHaveBeenCalledOnce();
    expect(fixture.counts.record).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ identifier: sha('e') }));
    expect(fixture.admitSiteRequest).toHaveBeenCalledExactlyOnceWith(sha('f'), environment);
  });

  it('uses an independent HEAD preflight with no signer, count, URL, or body', async () => {
    const fixture = createFixture();
    const response = await fixture.handlers.HEAD(
      request(availablePackageId, '1.0.0', 'HEAD'),
      Promise.resolve({ packageId: availablePackageId, version: '1.0.0' }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get(
      'X-Daoyuan-Artifact-SHA256',
    )).toBe(sha('b'));
    expect(response.headers.get(
      'X-Daoyuan-Artifact-Byte-Length',
    )).toBe('2048');
    await expect(response.text()).resolves.toBe('');
    expect(fixture.signer).not.toHaveBeenCalled();
    expect(fixture.counts.record).not.toHaveBeenCalled();
    expect(fixture.admitSiteRequest).toHaveBeenCalledExactlyOnceWith(sha('f'), environment);
  });

  it('rejects a metered HEAD before Registry reads without a response body', async () => {
    const fixture = createFixture();
    fixture.admitSiteRequest.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 17 });
    const response = await fixture.handlers.HEAD(
      request(availablePackageId, '1.0.0', 'HEAD'),
      Promise.resolve({ packageId: availablePackageId, version: '1.0.0' }),
    );

    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('17');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.text()).toBe('');
    expect(fixture.loadSnapshot).not.toHaveBeenCalled();
    expect(fixture.signer).not.toHaveBeenCalled();
    expect(fixture.counts.record).not.toHaveBeenCalled();
  });

  it('rejects anonymous requests before limiter, Registry, signer, and count', async () => {
    const fixture = createFixture({
      authenticate: async () => ({ kind: 'unauthenticated' }),
    });
    const response = await fixture.handlers.GET(
      request(availablePackageId, '1.0.0', 'GET'),
      Promise.resolve({ packageId: availablePackageId, version: '1.0.0' }),
    );

    expect(response.status).toBe(401);
    expect(response.headers.get('location')).toBeNull();
    expect(fixture.admitSiteRequest).not.toHaveBeenCalled();
    expect(fixture.loadSnapshot).not.toHaveBeenCalled();
    expect(fixture.signer).not.toHaveBeenCalled();
    expect(fixture.counts.record).not.toHaveBeenCalled();
  });

  it.each(unavailableCases)(
    'does not sign or count a %s artifact',
    async (_state, packageId, version) => {
      const fixture = createFixture();
      const response = await fixture.handlers.GET(
        request(packageId, version, 'GET'),
        Promise.resolve({ packageId, version }),
      );

      expect(response.status).toBe(404);
      expect(response.headers.get('location')).toBeNull();
      expect(fixture.signer).not.toHaveBeenCalled();
      expect(fixture.counts.record).not.toHaveBeenCalled();
    },
  );

  it('fails closed when the current Registry is unavailable', async () => {
    const fixture = createFixture({
      loadSnapshot: async () => {
        throw new MaterializedRegistryReadError();
      },
    });
    const response = await fixture.handlers.GET(
      request(availablePackageId, '1.0.0', 'GET'),
      Promise.resolve({ packageId: availablePackageId, version: '1.0.0' }),
    );

    expect(response.status).toBe(503);
    expect(response.headers.get('location')).toBeNull();
    expect(await response.text()).not.toContain('Materialized Registry');
    expect(fixture.signer).not.toHaveBeenCalled();
    expect(fixture.counts.record).not.toHaveBeenCalled();
  });

  it('discards a candidate capability when durable counting fails', async () => {
    const fixture = createFixture({
      count: async () => {
        throw new Error('Redis unavailable');
      },
    });
    const response = await fixture.handlers.GET(
      request(availablePackageId, '1.0.0', 'GET'),
      Promise.resolve({ packageId: availablePackageId, version: '1.0.0' }),
    );

    expect(response.status).toBe(503);
    expect(response.headers.get('location')).toBeNull();
    expect(await response.text()).not.toContain('token=secret');
    expect(fixture.signer).toHaveBeenCalledOnce();
    expect(fixture.counts.record).toHaveBeenCalledOnce();
  });

  it('rejects non-canonical request shape before authentication', async () => {
    const fixture = createFixture();
    const response = await fixture.handlers.GET(
      new Request(
        `https://daoyuan.example${
          registryArtifactDownloadApiPath(availablePackageId, '1.0.0')
        }?retry=1`,
      ),
      Promise.resolve({ packageId: availablePackageId, version: '1.0.0' }),
    );

    expect(response.status).toBe(400);
    expect(fixture.authenticate).not.toHaveBeenCalled();
  });
});
