import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as publicIndexQuery from '@daoyuan/registry/domain/public-index-query';

import {
  decodeRegistryIndexWire,
  migrateRegistrySnapshotDescriptorWireToCurrent,
} from '@daoyuan/domain/registry/snapshot';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';

import {
  WorkshopConsumerReleaseContentError,
  type WorkshopConsumerReleaseContentViewResultV1,
} from './consumer-contracts';
import {
  createWorkshopConsumerRegistrySession,
} from './consumer-registry-session';
import type {
  WorkshopConsumerReleaseContentSessionPort,
} from './consumer-release-content-session';
import type {
  WorkshopRegistrySnapshotAcceptance,
  WorkshopRegistrySnapshotHandle,
} from './snapshot-client';

import { WorkshopRegistrySnapshotUnavailableError } from '@daoyuan/domain/registry/consumer-failure';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const descriptorBytes = new Uint8Array([1, 2, 3]);
const indexBytes = new Uint8Array([4, 5, 6]);
const createdAt = Date.parse('2026-07-20T00:00:00.000Z');
const expiresAt = Date.parse('2026-07-27T00:00:00.000Z');

function acceptance(
  source: WorkshopRegistrySnapshotAcceptance['source'] = 'current',
  generation = '1',
): WorkshopRegistrySnapshotAcceptance {
  const descriptor = migrateRegistrySnapshotDescriptorWireToCurrent(
    registrySnapshotDescriptorWireSchemaV1.parse({
      schemaVersion: 1,
      trustDomain: 'preview',
      generation,
      createdAt: new Date(createdAt).toISOString(),
      expiresAt: new Date(expiresAt).toISOString(),
      contentBaseUrl: 'https://workshop-content.example/',
      indexPath:
        `workshop-static/registry/v1/indexes/${'a'.repeat(64)}.json`,
      indexSha256: 'a'.repeat(64),
      indexByteLength: indexBytes.byteLength,
      signature: {
        algorithm: 'Ed25519',
        keyId: 'preview-registry-v1',
        value: 'A'.repeat(86),
      },
    }),
  );
  const handle = Object.freeze({
    identity: Object.freeze({
      trustDomain: descriptor.trustDomain,
      generation: descriptor.generation,
      indexSha256: descriptor.indexSha256,
    }),
    descriptor,
    index: decodeRegistryIndexWire({
      schemaVersion: 1,
      cardManifests: [],
      packages: [],
    }),
    expiresAtEpochMilliseconds: expiresAt,
    copyDescriptorBytes: () => Uint8Array.from(descriptorBytes),
    copyIndexBytes: () => Uint8Array.from(indexBytes),
    isFreshAt: (observedAt: number) => (
      observedAt >= createdAt && observedAt < expiresAt
    ),
    assertFreshAt(observedAt: number): void {
      if (observedAt < createdAt || observedAt >= expiresAt) {
        throw new Error('snapshot expired');
      }
    },
  }) satisfies WorkshopRegistrySnapshotHandle;
  return Object.freeze({ handle, source });
}

describe('WorkshopConsumerRegistrySession', () => {
  it('reports unexpected query failures with the verified Index size and original cause', async () => {
    const fixed = acceptance();
    const cause = new TypeError('Registry projection failed');
    const createQuery = publicIndexQuery.createPublicIndexQuery;
    vi.spyOn(publicIndexQuery, 'createPublicIndexQuery').mockImplementationOnce((...args) => ({
      ...createQuery(...args),
      getConsumerPackagePage: () => { throw cause; },
    }));
    const session = createWorkshopConsumerRegistrySession({
      createSnapshotClient: () => ({ load: async () => fixed }),
      now: () => createdAt + 1,
    });
    const failure = await session.consumerRegistry.query({
      kind: 'latest-package', packageId: 'dlc:daoyuan.fixture',
    }).catch((error: unknown) => error);
    expect(failure).toMatchObject({
      workerCode: 'INTERNAL', cause,
      diagnostic: { queryKind: 'latest-package', packageCount: 0, cardManifestCount: 0, indexBytes: 3 },
    });
    expect(console.error).toHaveBeenCalledExactlyOnceWith(expect.any(String), failure);
  });

  it('eagerly pins one verified handle without loading Preview content', async () => {
    let now = createdAt + 1;
    const fixed = acceptance();
    const load = vi.fn(async () => fixed);
    const loadReleaseContentModule = vi.fn();
    const session = createWorkshopConsumerRegistrySession({
      createSnapshotClient: () => ({ load }),
      loadReleaseContentModule,
      now: () => now,
    });

    const disconnect = session.connect();
    expect(await session.retry()).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot()).toEqual({
      status: 'ready',
      failureReason: null,
      failureId: null,
      registrySnapshotSource: 'current',
      readOnly: false,
    });

    await expect(session.consumerRegistry.query({
      kind: 'latest-package',
      packageId: 'dlc:daoyuan.missing',
    })).resolves.toEqual({
      kind: 'not-found',
      resource: 'package',
    });
    expect(loadReleaseContentModule).not.toHaveBeenCalled();

    const first = await session.copyPinnedBytesForPreview();
    first.descriptorBytes[0] = 99;
    first.indexBytes[0] = 99;
    const second = await session.copyPinnedBytesForPreview();
    expect(second).toEqual({
      source: 'current',
      descriptorBytes,
      indexBytes,
    });
    expect(second.descriptorBytes).not.toBe(first.descriptorBytes);
    expect(second.indexBytes).not.toBe(first.indexBytes);

    now = expiresAt;
    expect(await session.retry()).toBe(false);
    expect(session.getSnapshot()).toEqual({
      status: 'expired',
      failureReason: null,
      failureId: null,
      registrySnapshotSource: 'current',
      readOnly: true,
    });
    await expect(session.copyPinnedBytesForPreview()).rejects.toThrow(
      'snapshot expired',
    );
    await expect(session.consumerRegistry.query({
      kind: 'latest-package',
      packageId: 'dlc:daoyuan.missing',
    })).resolves.toEqual({
      kind: 'not-found',
      resource: 'package',
    });
    expect(load).toHaveBeenCalledTimes(1);
    disconnect();
  });

  it('retries a failed bootstrap but never drifts after the first success', async () => {
    const first = acceptance('last-known-good', '1');
    const newer = acceptance('current', '2');
    const load = vi.fn()
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(newer);
    const session = createWorkshopConsumerRegistrySession({
      createSnapshotClient: () => ({ load }),
      now: () => createdAt + 1,
    });

    expect(await session.retry()).toBe(false);
    expect(session.getSnapshot()).toMatchObject({
      status: 'failed',
      failureReason: 'UNKNOWN',
    });
    expect(await session.retry()).toBe(true);
    expect(session.getSnapshot().failureReason).toBeNull();
    expect(session.getSnapshot().registrySnapshotSource).toBe('last-known-good');
    expect((await session.copyPinnedBytesForPreview()).source)
      .toBe('last-known-good');

    expect(await session.retry()).toBe(true);
    expect(load).toHaveBeenCalledTimes(2);
    expect(session.getSnapshot().registrySnapshotSource).toBe('last-known-good');
  });

  it('cancels an unfinished bootstrap after its final connection leaves', async () => {
    let rejectLoad!: (reason: unknown) => void;
    const load = vi.fn(() => new Promise<WorkshopRegistrySnapshotAcceptance>(
      (_resolve, reject) => {
        rejectLoad = reject;
      },
    ));
    const dispose = vi.fn(() => rejectLoad(new Error('session disposed')));
    const session = createWorkshopConsumerRegistrySession({
      createSnapshotClient: () => ({ dispose, load }),
      now: () => createdAt + 1,
    });

    const disconnect = session.connect();
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);
    disconnect();
    await Promise.resolve();
    await Promise.resolve();

    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('commits the acceptance only after its public query is constructed', async () => {
    const fixed = acceptance();
    const invalid = Object.freeze({
      ...fixed,
      handle: Object.freeze({
        ...fixed.handle,
        descriptor: Object.freeze({
          ...fixed.handle.descriptor,
          contentBaseUrl: 'https://workshop-content.example/?generation=bad',
        }),
      }),
    }) as WorkshopRegistrySnapshotAcceptance;
    const load = vi.fn()
      .mockResolvedValueOnce(invalid)
      .mockResolvedValueOnce(fixed);
    const session = createWorkshopConsumerRegistrySession({
      createSnapshotClient: () => ({ load }),
      now: () => createdAt + 1,
    });

    expect(await session.retry()).toBe(false);
    expect(session.getSnapshot().status).toBe('failed');
    expect(await session.retry()).toBe(true);
    expect(load).toHaveBeenCalledTimes(2);
    expect(session.getSnapshot().status).toBe('ready');
  });

  it('loads ReleaseDocument support only on open and retries a failed import', async () => {
    const dispose = vi.fn();
    const open = vi.fn(async () => ({ packageId: 'x' }) as never);
    const query = vi.fn(async () => ({
      kind: 'entries',
      projection: {},
    }) as WorkshopConsumerReleaseContentViewResultV1);
    const releaseSession = {
      open,
      matchesEntries: vi.fn(async () => false),
      query,
      dispose,
    } satisfies WorkshopConsumerReleaseContentSessionPort;
    const loadReleaseContentModule = vi.fn()
      .mockRejectedValueOnce(new Error('chunk unavailable'))
      .mockResolvedValueOnce({
        createWorkshopConsumerReleaseContentSession: () => releaseSession,
      });
    const session = createWorkshopConsumerRegistrySession({
      createSnapshotClient: () => ({ load: async () => acceptance() }),
      loadReleaseContentModule,
      now: () => createdAt + 1,
    });

    await expect(session.releaseContent.query(
      'dlc:daoyuan.missing',
      '1.0.0',
      { kind: 'entries', offset: 0 },
    )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });
    expect(loadReleaseContentModule).not.toHaveBeenCalled();

    await expect(session.releaseContent.open(
      'dlc:daoyuan.missing',
      '1.0.0',
    )).rejects.toThrow('chunk unavailable');
    await expect(session.releaseContent.open(
      'dlc:daoyuan.missing',
      '1.0.0',
    )).resolves.toEqual({ packageId: 'x' });
    expect(loadReleaseContentModule).toHaveBeenCalledTimes(2);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('rejects an uncached open at exact expiry without importing its module', async () => {
    const loadReleaseContentModule = vi.fn();
    const session = createWorkshopConsumerRegistrySession({
      createSnapshotClient: () => ({ load: async () => acceptance() }),
      loadReleaseContentModule,
      now: () => expiresAt,
    });

    await expect(session.releaseContent.open(
      'dlc:daoyuan.missing',
      '1.0.0',
    )).rejects.toEqual(
      new WorkshopConsumerReleaseContentError('SNAPSHOT_EXPIRED'),
    );
    expect(loadReleaseContentModule).not.toHaveBeenCalled();
  });

  it('delegates cached opens after expiry without importing a new session', async () => {
    let now = expiresAt - 1;
    const cachedKeys = new Set<string>();
    const open = vi.fn(async (packageId: string, requestedVersion: string) => {
      const key = `${packageId}@${requestedVersion}`;
      if (cachedKeys.has(key)) return { packageId } as never;
      if (now >= expiresAt) {
        throw new WorkshopConsumerReleaseContentError('SNAPSHOT_EXPIRED');
      }
      cachedKeys.add(key);
      return { packageId } as never;
    });
    const loadReleaseContentModule = vi.fn(async () => ({
      createWorkshopConsumerReleaseContentSession: () => ({
        open,
        matchesEntries: vi.fn(async () => false),
        query: vi.fn(),
        dispose: vi.fn(),
      }) satisfies WorkshopConsumerReleaseContentSessionPort,
    }));
    const session = createWorkshopConsumerRegistrySession({
      createSnapshotClient: () => ({ load: async () => acceptance() }),
      loadReleaseContentModule,
      now: () => now,
    });

    await expect(session.releaseContent.open(
      'dlc:daoyuan.cached',
      '1.0.0',
    )).resolves.toEqual({ packageId: 'dlc:daoyuan.cached' });
    now = expiresAt;
    await expect(session.releaseContent.open(
      'dlc:daoyuan.cached',
      '1.0.0',
    )).resolves.toEqual({ packageId: 'dlc:daoyuan.cached' });
    await expect(session.releaseContent.open(
      'dlc:daoyuan.uncached',
      '1.0.0',
    )).rejects.toEqual(
      new WorkshopConsumerReleaseContentError('SNAPSHOT_EXPIRED'),
    );
    expect(loadReleaseContentModule).toHaveBeenCalledTimes(1);
  });
});


it.each(['factory', 'load'] as const)('attaches a local report identity at the final %s failure owner', async (stage) => {
  const failure = new WorkshopRegistrySnapshotUnavailableError('CRYPTO_OPERATION_FAILED');
  const session = createWorkshopConsumerRegistrySession({
    createSnapshotClient: () => {
      if (stage === 'factory') throw failure;
      return { load: async () => { throw failure; } };
    },
  });
  expect(await session.retry()).toBe(false);
  expect(failure.failureId).toEqual(expect.any(String));
  expect(failure.reportedByServer).toBe(false);
  expect(session.getSnapshot().failureId).toBe(failure.failureId);
  expect(console.error).toHaveBeenCalledOnce();
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining(failure.failureId!), failure);
});

it('does not report normal cancellation or successful last-known-good acceptance', async () => {
  const session = createWorkshopConsumerRegistrySession({
    createSnapshotClient: () => ({ load: async () => { throw new WorkshopRegistrySnapshotUnavailableError('SNAPSHOT_ABORTED'); } }),
  });
  expect(await session.retry()).toBe(false);
  expect(session.getSnapshot().status).toBe('loading');
  const degraded = createWorkshopConsumerRegistrySession({
    createSnapshotClient: () => ({ load: async () => acceptance('last-known-good') }),
    now: () => createdAt + 1,
  });
  expect(await degraded.retry()).toBe(true);
  expect(degraded.getSnapshot().failureId).toBeNull();
  expect(console.error).not.toHaveBeenCalled();
});
