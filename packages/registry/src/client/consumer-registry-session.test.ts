import * as TestClock from 'effect/testing/TestClock';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import * as publicIndexQuery from '@daoyuan/registry/domain/public-index-query';

import { cardManifestDataSchemaV1, cardManifestDataSchemaV2 } from '@daoyuan/domain/card-manifest';
import { compactRegistryCardManifest } from '@daoyuan/domain/registry/card-manifest';
import {
  RegistryIndexSchemaVersion,
  decodeRegistryIndexWire,
  type RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { createdAt, expiresAt, snapshotHandle } from '../../testing/snapshot-handle';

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
} from './snapshot-client';

import { WorkshopRegistrySnapshotUnavailableError } from '@daoyuan/domain/registry/consumer-failure';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const descriptorBytes = new Uint8Array([1, 2, 3]);
const indexBytes = new Uint8Array([4, 5, 6]);

function acceptance(
  outcome: 'current' | WorkshopRegistrySnapshotUnavailableError = 'current',
  generation = '1',
  cardManifests: RegistryIndex['cardManifests'] = [],
): WorkshopRegistrySnapshotAcceptance {
  const index = {
    ...decodeRegistryIndexWire({ schemaVersion: 1, cardManifests: [], packages: [] }),
    cardManifests,
  };
  const handle = snapshotHandle(index, generation, 'a'.repeat(64), descriptorBytes, indexBytes);
  return Object.freeze(outcome === 'current'
    ? { handle, source: outcome }
    : { handle, source: 'last-known-good', refreshFailure: outcome });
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

  it('reads its loaded Index at once, and refuses before one is loaded', async () => {
    const session = createWorkshopConsumerRegistrySession({
      createSnapshotClient: () => ({ load: async () => acceptance() }),
      now: () => createdAt + 1,
    });
    const everything = { type: 'all', tag: null } as const;
    expect(() => session.consumerRegistry.collection(everything))
      .toThrow(expect.objectContaining({ workerCode: 'REGISTRY_NOT_READY' }));
    await session.retry();

    expect(session.consumerRegistry.collection(everything)).toEqual([]);
    expect(session.consumerRegistry.packageCover('dlc:daoyuan.missing')).toBeNull();
    expect(session.consumerRegistry.packageName('dlc:daoyuan.missing')).toBeNull();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('reads a card manifest from the pinned Index and answers null for a card it does not list', async () => {
    const manifest = cardManifestDataSchemaV2.parse((await loadPublishedCardCoreSnapshot('5.7.0')).published.data);
    const load = vi.fn(async () => acceptance('current', '1', [manifest]));
    const session = createWorkshopConsumerRegistrySession({
      createSnapshotClient: () => ({ load }),
      now: () => createdAt + 1,
    });
    await expect(session.cardManifest('5.7.0')).resolves.toEqual(manifest);
    await expect(session.cardManifest('5.1.0')).resolves.toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it.each(['5.5.7', '5.6.0'])('reads the published manifest of card %s, which the Index carries in compact form', async (coreVersion) => {
    const published = cardManifestDataSchemaV1.parse((await loadPublishedCardCoreSnapshot(coreVersion)).published.data);
    const { cardManifests } = decodeRegistryIndexWire({
      schemaVersion: RegistryIndexSchemaVersion,
      cardManifests: [compactRegistryCardManifest(published)],
      openingDirectory: { sha256: 'b'.repeat(64), byteLength: 2 },
      packages: [],
    });
    const session = createWorkshopConsumerRegistrySession({
      createSnapshotClient: () => ({ load: async () => acceptance('current', '1', cardManifests) }),
      now: () => createdAt + 1,
    });
    await expect(session.cardManifest(coreVersion)).resolves.toEqual(published);
  });

  it('refuses a card manifest from an expired snapshot', async () => {
    const manifest = cardManifestDataSchemaV2.parse((await loadPublishedCardCoreSnapshot('5.7.0')).published.data);
    const session = createWorkshopConsumerRegistrySession({
      createSnapshotClient: () => ({ load: async () => acceptance('current', '1', [manifest]) }),
      now: () => expiresAt,
    });
    await expect(session.cardManifest('5.7.0')).rejects.toThrow('snapshot expired');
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
      failure: null,
      refreshFailure: null,
      registrySnapshotSource: 'current',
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
      descriptorBytes,
      indexBytes,
    });

    now = expiresAt;
    expect(await session.retry()).toBe(false);
    expect(session.getSnapshot()).toEqual({
      status: 'expired',
      failureReason: null,
      failure: null,
      refreshFailure: null,
      registrySnapshotSource: 'current',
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

  it('expires when the signed expiry passes', async () => {
    const clock = makeTestRunner();
    await clock.runner.runPromiseExit(TestClock.setTime(createdAt + 1));
    const session = createWorkshopConsumerRegistrySession({
      createSnapshotClient: () => ({ load: async () => acceptance() }),
      runner: clock.runner,
    });
    expect(await session.retry()).toBe(true);

    await clock.advance(expiresAt - createdAt - 2);
    expect(session.getSnapshot()).toMatchObject({ status: 'ready' });
    await clock.advance(1);
    expect(session.getSnapshot()).toMatchObject({ status: 'expired' });
    await clock.dispose();
  });

  it('retries a failed bootstrap but never drifts after the first success', async () => {
    const first = acceptance(new WorkshopRegistrySnapshotUnavailableError('DESCRIPTOR_SOURCE_UNAVAILABLE'), '1');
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
    const unavailable = new Error('chunk unavailable');
    const loadReleaseContentModule = vi.fn()
      .mockRejectedValueOnce(unavailable)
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
    )).rejects.toMatchObject({ component: 'registry_release_content', reason: 'module-load-failed', cause: unavailable });
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('registry.load_release_document'), expect.objectContaining({ cause: unavailable }),
    );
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
  expect(session.getSnapshot().failure).toMatchObject({
    failureId: failure.failureId, operation: 'load_consumer_snapshot', component: 'registry_snapshot',
    reason: 'CRYPTO_OPERATION_FAILED', code: 'WORKSHOP_REGISTRY_SNAPSHOT_UNAVAILABLE',
  });
  expect(console.error).toHaveBeenCalledOnce();
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining(failure.failureId!), failure);
});

it('does not report normal cancellation', async () => {
  const session = createWorkshopConsumerRegistrySession({
    createSnapshotClient: () => ({ load: async () => { throw new WorkshopRegistrySnapshotUnavailableError('SNAPSHOT_ABORTED'); } }),
  });
  expect(await session.retry()).toBe(false);
  expect(session.getSnapshot().status).toBe('loading');
  expect(console.error).not.toHaveBeenCalled();
});

it('serves the last known good directory and reports once why the current one could not be checked', async () => {
  const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
  const session = createWorkshopConsumerRegistrySession({
    createSnapshotClient: () => ({
      load: async () => acceptance(new WorkshopRegistrySnapshotUnavailableError('DESCRIPTOR_SOURCE_UNAVAILABLE', { failureId })),
    }),
    now: () => createdAt + 1,
  });

  expect(await session.retry()).toBe(true);
  expect(await session.retry()).toBe(true);

  expect(session.getSnapshot()).toMatchObject({
    status: 'ready', failure: null, registrySnapshotSource: 'last-known-good',
    refreshFailure: { failureId, serverFailureId: failureId, reason: 'DESCRIPTOR_SOURCE_UNAVAILABLE' },
  });
  expect(console.error).toHaveBeenCalledOnce();
});
