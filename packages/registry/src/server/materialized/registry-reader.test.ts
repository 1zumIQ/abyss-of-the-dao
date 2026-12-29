import { contentBaseUrl, createSignedChain, emptyIndex, keyId } from '../../../testing/signed-snapshot';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

import {
  RegistryIndexSchemaVersion,
  encodeRegistryCanonicalJson,
} from '@daoyuan/domain/registry/snapshot';
import {
  registrySnapshotDescriptorWireSchemaV1,
} from '@daoyuan/domain/registry/authority';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';

import {
  createMaterializedRegistryReader,
  type MaterializedRegistrySnapshot,
  type MaterializedRegistryByteFetcher,
  type MaterializedRegistryBuiltInTrustRoot,
  type MaterializedRegistryCurrentPointerReader,
} from './registry-reader';

// Counts whole-Index decodes: the CPU-heavy step a generation pays at most once per isolate.
const indexDecodes = vi.hoisted(() => ({ count: 0 }));
vi.mock('@daoyuan/domain/registry/snapshot', async (importOriginal) => {
  const original = await importOriginal<typeof import('@daoyuan/domain/registry/snapshot')>();
  return {
    ...original,
    authenticateRegistryIndexBytesAgainstDescriptorV1: async (
      ...input: Parameters<typeof original.authenticateRegistryIndexBytesAgainstDescriptorV1>
    ) => {
      const authenticated = await original.authenticateRegistryIndexBytesAgainstDescriptorV1(...input);
      return {
        decode() {
          indexDecodes.count += 1;
          return authenticated.decode();
        },
      };
    },
  };
});

const utf8Encoder = new TextEncoder();
const unavailableRegistryFailure = {
  name: 'MaterializedRegistryReadError',
  message: 'Materialized Registry is unavailable',
  code: 'MATERIALIZED_REGISTRY_READ_FAILED',
};

function trustRoot(
  rawPublicKey: Uint8Array,
  overrides: Partial<MaterializedRegistryBuiltInTrustRoot> = {},
): MaterializedRegistryBuiltInTrustRoot {
  return {
    trustDomain: 'preview',
    contentBaseUrl,
    keys: [{ keyId, rawPublicKey }],
    ...overrides,
  };
}

function chainFetcher(chain: Awaited<ReturnType<typeof createSignedChain>>) {
  return vi.fn<MaterializedRegistryByteFetcher>(async (url) => {
    if (url === chain.indexUrl) return chain.indexBytes;
    throw new Error(`private provider URL: ${url}`);
  });
}

function chainPointerReader(chain: Awaited<ReturnType<typeof createSignedChain>>) {
  return vi.fn<MaterializedRegistryCurrentPointerReader>(async () => (
    chain.descriptorBytes
  ));
}

describe('materialized Registry SSR reader', () => {
  it('loads exactly one signed generation and gives immutable bytes force-cache semantics', async () => {
    const chain = await createSignedChain();
    const readCurrentPointer = chainPointerReader(chain);
    const fetchImmutableBytes = chainFetcher(chain);
    const load = createMaterializedRegistryReader({
      readCurrentPointer,
      fetchImmutableBytes,
      builtInTrustRoot: trustRoot(chain.rawPublicKey),
    });

    const snapshot = await load();

    expect(readCurrentPointer).toHaveBeenCalledOnce();
    expect(fetchImmutableBytes.mock.calls).toEqual([
      [chain.indexUrl, { cache: 'force-cache', expectedByteLength: chain.indexBytes.byteLength }],
    ]);
    expect(snapshot.descriptor).toEqual(chain.descriptor);
    expect(snapshot.index).toEqual({ ...emptyIndex, schemaVersion: RegistryIndexSchemaVersion, openingDirectory: null });
  });

  it('re-reads the current pointer but reuses only a fully verified immutable snapshot', async () => {
    const chain = await createSignedChain();
    const readCurrentPointer = chainPointerReader(chain);
    const fetchImmutableBytes = chainFetcher(chain);
    const load = createMaterializedRegistryReader({
      readCurrentPointer,
      fetchImmutableBytes,
      builtInTrustRoot: trustRoot(chain.rawPublicKey),
    });

    const first = await load();
    const second = await load();

    expect(readCurrentPointer).toHaveBeenCalledTimes(2);
    expect(fetchImmutableBytes).toHaveBeenCalledOnce();
    expect(second).toBe(first);
  });

  it('authenticates current before exposing its identity and pins a deferred Index read', async () => {
    const chain = await createSignedChain();
    const pointer = chainPointerReader(chain);
    const fetchIndex = chainFetcher(chain);
    const reader = createMaterializedRegistryReader({
      readCurrentPointer: pointer,
      fetchImmutableBytes: fetchIndex,
      builtInTrustRoot: trustRoot(chain.rawPublicKey),
    });

    const current = await reader.readCurrent();
    expect(current.indexSha256).toBe(chain.descriptor.indexSha256);
    expect(fetchIndex).not.toHaveBeenCalled();
    pointer.mockRejectedValueOnce(new Error('current pointer changed'));
    expect((await current.loadSnapshot()).descriptor).toEqual(chain.descriptor);
    expect(pointer).toHaveBeenCalledOnce();
    expect(fetchIndex).toHaveBeenCalledOnce();

    const wrongKey = Uint8Array.from(chain.rawPublicKey, (byte, index) => index === 0 ? byte ^ 1 : byte);
    const untrusted = createMaterializedRegistryReader({
      readCurrentPointer: chainPointerReader(chain),
      fetchImmutableBytes: fetchIndex,
      builtInTrustRoot: trustRoot(wrongKey),
    });
    await expect(untrusted.readCurrent()).rejects.toMatchObject({
      code: 'MATERIALIZED_REGISTRY_READ_FAILED',
    });
    expect(fetchIndex).toHaveBeenCalledOnce();
  });

  describe('concurrent cold reads of one generation', () => {
    // The owner renews its lease and a concurrent reader polls it.
    let clock: TestRunner;
    beforeEach(() => { clock = makeTestRunner(); });
    afterEach(async () => { await clock.dispose(); });

    // Reads verify with real WebCrypto off the event loop, so a loaded runner
    // can spend any number of turns before the digest returns: the bound is
    // wall time, never the virtual clock the leases run on.
    const verification = { timeout: 10_000, interval: 1 } as const;
    async function until(done: () => boolean) {
      await vi.waitFor(() => expect(done()).toBe(true), verification);
    }

    /** Waits until a read polls for another read's lease on the virtual clock. */
    async function waitingForLease() {
      await until(() => clock.pendingSleeps() >= 2);
    }

    async function blockedReader() {
      const chain = await createSignedChain();
      const fetches: Array<Readonly<{
        resolve: (bytes: Uint8Array) => void;
        reject: (error: Error) => void;
      }>> = [];
      const fetchImmutableBytes = vi.fn<MaterializedRegistryByteFetcher>(() => (
        new Promise<Uint8Array>((resolve, reject) => { fetches.push({ resolve, reject }); })
      ));
      const load = createMaterializedRegistryReader({
        readCurrentPointer: chainPointerReader(chain),
        fetchImmutableBytes,
        builtInTrustRoot: trustRoot(chain.rawPublicKey),
        runner: clock.runner,
      });
      return { chain, fetches, fetchImmutableBytes, load };
    }

    it('wait for the reading request instead of fetching the Index again', async () => {
      const { chain, fetches, fetchImmutableBytes, load } = await blockedReader();
      const decodesBefore = indexDecodes.count;

      const first = load();
      await until(() => fetchImmutableBytes.mock.calls.length === 1);
      const second = load();
      await waitingForLease();
      fetches[0]!.resolve(chain.indexBytes);
      const firstSnapshot = await first;
      await clock.advance(100);

      await expect(second).resolves.toBe(firstSnapshot);
      expect(fetchImmutableBytes).toHaveBeenCalledOnce();
      expect(indexDecodes.count - decodesBefore).toBe(1);
    });

    it('keeps one active slow Index read until it settles', async () => {
      const { chain, fetches, fetchImmutableBytes, load } = await blockedReader();
      const first = load();
      await until(() => fetches.length === 1);
      const second = load();
      await waitingForLease();
      await clock.advance(4_000);
      expect(fetchImmutableBytes).toHaveBeenCalledOnce();
      fetches[0]!.resolve(chain.indexBytes);
      const snapshot = await first;
      await clock.advance(100);
      await expect(second).resolves.toBe(snapshot);
      expect(clock.pendingSleeps()).toBe(0);
    });

    it('take over at once when the reading request fails', async () => {
      const { chain, fetches, fetchImmutableBytes, load } = await blockedReader();

      const canceled = load().catch((error: unknown) => error);
      await until(() => fetchImmutableBytes.mock.calls.length === 1);
      const concurrent = load();
      await waitingForLease();
      fetches[0]!.reject(Object.assign(new Error('synthetic canceled request'), { code: 'ETIMEDOUT' }));
      await expect(canceled).resolves.toMatchObject(unavailableRegistryFailure);
      // Its next poll finds the lease released and reads the generation itself.
      await clock.advance(await clock.nextWakeUp());
      await vi.waitFor(() => expect(fetchImmutableBytes).toHaveBeenCalledTimes(2));
      fetches[1]!.resolve(chain.indexBytes);

      await expect(concurrent).resolves.toMatchObject({ descriptor: { generation: '42' } });
    });

    it('take over a reading request that never settles and still decode the generation once', async () => {
      const { chain, fetches, fetchImmutableBytes, load } = await blockedReader();
      const decodesBefore = indexDecodes.count;

      const stranded = load();
      await until(() => fetchImmutableBytes.mock.calls.length === 1);
      const waiting = load();
      await waitingForLease();
      // Well past any lease: the first request's I/O is treated as stranded.
      await clock.advance(60_000);
      await vi.waitFor(() => expect(fetchImmutableBytes).toHaveBeenCalledTimes(2));
      // Both bytes then arrive before either read has verified them.
      for (const fetch of fetches) fetch.resolve(chain.indexBytes);
      const [strandedSnapshot, waitingSnapshot] = await Promise.all([stranded, waiting]);

      expect(waitingSnapshot).toBe(strandedSnapshot);
      expect(indexDecodes.count - decodesBefore).toBe(1);
    });
  });

  it.each(['generation', 'indexSha256', 'signature'] as const)(
    'rejects changed %s after warming the verified snapshot and recovers only with valid current',
    async (field) => {
      const chain = await createSignedChain();
      let currentBytes: Uint8Array = Uint8Array.from(chain.descriptorBytes);
      const fetchImmutableBytes = chainFetcher(chain);
      const load = createMaterializedRegistryReader({
        readCurrentPointer: async () => currentBytes,
        fetchImmutableBytes,
        builtInTrustRoot: trustRoot(chain.rawPublicKey),
      });
      const first = await load();
      const displaced = structuredClone(chain.descriptor);
      if (field === 'generation') displaced.generation = '43';
      if (field === 'indexSha256') {
        displaced.indexSha256 = 'f'.repeat(64);
        displaced.indexPath = `workshop-static/registry/v1/indexes/${displaced.indexSha256}.json`;
      }
      if (field === 'signature') displaced.signature.value = 'A'.repeat(86);
      const changed = encodeRegistryCanonicalJson(registrySnapshotDescriptorWireSchemaV1, displaced).bytes;
      currentBytes = changed;
      await expect(load()).rejects.toMatchObject(unavailableRegistryFailure);
      currentBytes = Uint8Array.from(chain.descriptorBytes);
      await expect(load()).resolves.toBe(first);
      expect(fetchImmutableBytes).toHaveBeenCalledOnce();
    },
  );

  it('fails closed when current becomes malformed or unavailable after a warm read', async () => {
    const chain = await createSignedChain();
    const pointer = chainPointerReader(chain);
    const load = createMaterializedRegistryReader({
      readCurrentPointer: pointer,
      fetchImmutableBytes: chainFetcher(chain),
      builtInTrustRoot: trustRoot(chain.rawPublicKey),
    });
    const first = await load();
    pointer.mockResolvedValueOnce(utf8Encoder.encode('{"schemaVersion":1,"schemaVersion":1}'));
    const malformed = await load().catch((error: unknown) => error);
    expect(malformed).toMatchObject(unavailableRegistryFailure);
    expect(readWorkshopFailurePhase(malformed)).toMatchObject({
      phase: 'registry_descriptor_verify',
      code: 'REGISTRY_CANONICAL_WIRE_BYTES_INVALID',
    });
    const providerError = Object.assign(new Error('synthetic private provider unavailable'), {
      code: 'ETIMEDOUT',
    });
    pointer.mockRejectedValueOnce(providerError);
    const unavailable = await load().catch((error: unknown) => error);
    expect(unavailable).toMatchObject(unavailableRegistryFailure);
    expect(unavailable).toHaveProperty('cause', providerError);
    expect(unavailable).toMatchObject({
      diagnostics: {
        trustDomain: 'preview', contentBaseUrl, verifiedCacheEnabled: true,
        verifiedCacheEntries: 1, verifiedCacheBytes: chain.indexBytes.byteLength,
      },
    });
    expect(readWorkshopFailurePhase(unavailable)).toMatchObject({
      phase: 'registry_current_read',
      classification: 'network_timeout',
      code: 'ETIMEDOUT',
      durationMs: expect.any(Number),
    });
    await expect(load()).resolves.toBe(first);
  });

  it('does not retain a failed read and retries the same identity', async () => {
    const chain = await createSignedChain();
    let available = false;
    const readCurrentPointer = chainPointerReader(chain);
    const fetchImmutableBytes = vi.fn<MaterializedRegistryByteFetcher>(async () => {
      if (!available) throw Object.assign(new Error('private provider failure'), { code: 'ETIMEDOUT' });
      return chain.indexBytes;
    });
    const load = createMaterializedRegistryReader({
      readCurrentPointer,
      fetchImmutableBytes,
      builtInTrustRoot: trustRoot(chain.rawPublicKey),
    });

    const failures = await Promise.all([
      load().catch((error: unknown) => error),
      load().catch((error: unknown) => error),
    ]);
    for (const failure of failures) {
      expect(failure).toMatchObject(unavailableRegistryFailure);
      expect(failure).toMatchObject({ diagnostics: {
        generation: '42', indexSha256: chain.descriptor.indexSha256,
        expiresAt: chain.descriptor.expiresAt, verifiedCacheEntries: 0,
      } });
      expect(readWorkshopFailurePhase(failure)).toMatchObject({
        phase: 'registry_index_read',
        classification: 'network_timeout',
        code: 'ETIMEDOUT',
      });
    }
    available = true;
    await expect(load()).resolves.toMatchObject({
      descriptor: { generation: '42' },
    });
  });

  it('enforces both entry and canonical-byte LRU limits', async () => {
    const first = await createSignedChain({ generation: '42' });
    const second = await createSignedChain({
      generation: '43',
      signature: {
        algorithm: 'Ed25519',
        keyId: 'workshop-preview-reader-v2',
        value: 'A'.repeat(86),
      },
    });
    const pointers = [
      first.descriptorBytes,
      second.descriptorBytes,
      first.descriptorBytes,
    ];
    const readCurrentPointer = vi.fn<MaterializedRegistryCurrentPointerReader>(
      async () => pointers.shift() ?? first.descriptorBytes,
    );
    const fetchImmutableBytes = vi.fn<MaterializedRegistryByteFetcher>(
      async (url) => {
        if (url === first.indexUrl) return first.indexBytes;
        if (url === second.indexUrl) return second.indexBytes;
        throw new Error('unexpected source');
      },
    );
    const load = createMaterializedRegistryReader({
      readCurrentPointer,
      fetchImmutableBytes,
      builtInTrustRoot: {
        trustDomain: 'preview',
        contentBaseUrl,
        keys: [
          { keyId, rawPublicKey: first.rawPublicKey },
          {
            keyId: second.descriptor.signature.keyId,
            rawPublicKey: second.rawPublicKey,
          },
        ],
      },
      verifiedSnapshotCache: {
        maxEntries: 1,
        maxCanonicalBytes: first.indexBytes.byteLength,
      },
    });

    await load();
    await load();
    await load();
    expect(fetchImmutableBytes).toHaveBeenCalledTimes(3);

    const noByteBudgetCache = createMaterializedRegistryReader({
      readCurrentPointer: chainPointerReader(first),
      fetchImmutableBytes,
      builtInTrustRoot: trustRoot(first.rawPublicKey),
      verifiedSnapshotCache: {
        maxEntries: 1,
        maxCanonicalBytes: first.indexBytes.byteLength - 1,
      },
    });
    await noByteBudgetCache();
    await noByteBudgetCache();
    expect(fetchImmutableBytes).toHaveBeenCalledTimes(5);
  });

  it('re-reads mutable current for every load without consulting another source', async () => {
    const first = await createSignedChain({ generation: '42' });
    const second = await createSignedChain({
      generation: '43',
      signature: {
        algorithm: 'Ed25519',
        keyId: 'workshop-preview-reader-v2',
        value: 'A'.repeat(86),
      },
    });
    let next = first;
    const readCurrentPointer = vi.fn<MaterializedRegistryCurrentPointerReader>(async () => {
      const selected = next;
      next = second;
      return selected.descriptorBytes;
    });
    const fetchImmutableBytes = vi.fn<MaterializedRegistryByteFetcher>(async (url) => {
      if (url === first.indexUrl) return first.indexBytes;
      if (url === second.indexUrl) return second.indexBytes;
      throw new Error('unexpected private source');
    });
    const keys = [
      { keyId, rawPublicKey: first.rawPublicKey },
      { keyId: second.descriptor.signature.keyId, rawPublicKey: second.rawPublicKey },
    ];
    const load = createMaterializedRegistryReader({
      readCurrentPointer,
      fetchImmutableBytes,
      builtInTrustRoot: { trustDomain: 'preview', contentBaseUrl, keys },
    });

    await expect(load()).resolves.toMatchObject({ descriptor: { generation: '42' } });
    await expect(load()).resolves.toMatchObject({ descriptor: { generation: '43' } });

    expect(readCurrentPointer).toHaveBeenCalledTimes(2);
    expect(fetchImmutableBytes).toHaveBeenCalledTimes(2);
  });

  it('allows a correctly signed expired descriptor for read-only SSR', async () => {
    const chain = await createSignedChain({
      createdAt: '2020-01-01T00:00:00.000Z',
      expiresAt: '2020-01-08T00:00:00.000Z',
    });
    const load = createMaterializedRegistryReader({
      readCurrentPointer: chainPointerReader(chain),
      fetchImmutableBytes: chainFetcher(chain),
      builtInTrustRoot: trustRoot(chain.rawPublicKey),
    });

    await expect(load()).resolves.toMatchObject({
      descriptor: { expiresAt: '2020-01-08T00:00:00.000Z' },
    });
  });

  it('rejects a correctly signed generation before its start time', async () => {
    const chain = await createSignedChain({
      createdAt: '2099-01-01T00:00:00.000Z',
      expiresAt: '2099-01-08T00:00:00.000Z',
    });
    const readCurrentPointer = chainPointerReader(chain);
    const fetchImmutableBytes = chainFetcher(chain);
    const load = createMaterializedRegistryReader({
      readCurrentPointer,
      fetchImmutableBytes,
      builtInTrustRoot: trustRoot(chain.rawPublicKey),
    });

    const error = await load().catch((caught: unknown) => caught);
    expect(error).toMatchObject(unavailableRegistryFailure);
    expect(readWorkshopFailurePhase(error)).toMatchObject({
      phase: 'registry_descriptor_verify',
      code: 'REGISTRY_SNAPSHOT_NOT_YET_VALID',
    });
    expect(readCurrentPointer).toHaveBeenCalledOnce();
    expect(fetchImmutableBytes).not.toHaveBeenCalled();
  });

  it.each([
    ['hostile UTF-8', Uint8Array.from([0xc3, 0x28])],
    ['duplicate members', utf8Encoder.encode('{"schemaVersion":1,"schemaVersion":1}')],
  ])('rejects %s before consulting an immutable object', async (_name, bytes) => {
    const chain = await createSignedChain();
    const readCurrentPointer = vi.fn<MaterializedRegistryCurrentPointerReader>()
      .mockResolvedValue(bytes);
    const fetchImmutableBytes = vi.fn<MaterializedRegistryByteFetcher>();
    const load = createMaterializedRegistryReader({
      readCurrentPointer,
      fetchImmutableBytes,
      builtInTrustRoot: trustRoot(chain.rawPublicKey),
    });

    await expect(load()).rejects.toMatchObject(unavailableRegistryFailure);
    expect(readCurrentPointer).toHaveBeenCalledOnce();
    expect(fetchImmutableBytes).not.toHaveBeenCalled();
  });

  it('fails closed on unknown schema, signature, domain, key, or content base', async () => {
    const chain = await createSignedChain();
    const unknownSchemaBytes = utf8Encoder.encode(canonicalizeJson({
      ...chain.descriptor,
      schemaVersion: 2,
    }));
    const cases: Array<readonly [
      string,
      Uint8Array,
      MaterializedRegistryBuiltInTrustRoot,
    ]> = [
      ['unknown schema', unknownSchemaBytes, trustRoot(chain.rawPublicKey)],
      [
        'bad signature',
        encodeRegistryCanonicalJson(registrySnapshotDescriptorWireSchemaV1, {
          ...chain.descriptor,
          signature: { ...chain.descriptor.signature, value: 'A'.repeat(86) },
        }).bytes,
        trustRoot(chain.rawPublicKey),
      ],
      [
        'wrong trust domain',
        chain.descriptorBytes,
        trustRoot(chain.rawPublicKey, { trustDomain: 'production' }),
      ],
      [
        'unknown key',
        chain.descriptorBytes,
        trustRoot(chain.rawPublicKey, {
          keys: [{ keyId: 'another-key', rawPublicKey: chain.rawPublicKey }],
        }),
      ],
      [
        'wrong content base',
        chain.descriptorBytes,
        trustRoot(chain.rawPublicKey, {
          contentBaseUrl: 'https://other-content.example/',
        }),
      ],
    ];

    for (const [name, descriptorBytes, configuredTrustRoot] of cases) {
      const readCurrentPointer = vi.fn<MaterializedRegistryCurrentPointerReader>()
        .mockResolvedValue(descriptorBytes);
      const fetchImmutableBytes = vi.fn<MaterializedRegistryByteFetcher>();
      const load = createMaterializedRegistryReader({
        readCurrentPointer,
        fetchImmutableBytes,
        builtInTrustRoot: configuredTrustRoot,
      });

      const error = await load().catch((caught: unknown) => caught);
      expect(error).toMatchObject(unavailableRegistryFailure);
      expect(readWorkshopFailurePhase(error)).toMatchObject({
        phase: 'registry_descriptor_verify',
        code: name === 'unknown schema'
          ? 'REGISTRY_WIRE_SCHEMA_VERSION_UNSUPPORTED'
          : 'REGISTRY_SNAPSHOT_SIGNATURE_INVALID',
      });
      expect(readCurrentPointer).toHaveBeenCalledOnce();
      expect(fetchImmutableBytes).not.toHaveBeenCalled();
    }
  });

  it('rejects a displaced Index and hides provider and verification detail', async () => {
    const chain = await createSignedChain();
    const wrongIndex = utf8Encoder.encode(canonicalizeJson({
      ...emptyIndex,
      packages: [],
      displaced: 'private payload',
    }));
    const readCurrentPointer = chainPointerReader(chain);
    const fetchImmutableBytes = vi.fn<MaterializedRegistryByteFetcher>(async (url) => {
      if (url === chain.indexUrl) return wrongIndex;
      throw new Error('secret database fallback');
    });
    const load = createMaterializedRegistryReader({
      readCurrentPointer,
      fetchImmutableBytes,
      builtInTrustRoot: trustRoot(chain.rawPublicKey),
    });

    const error = await load().catch((caught: unknown) => caught);

    expect(error).toMatchObject(unavailableRegistryFailure);
    expect(readWorkshopFailurePhase(error)).toMatchObject({
      phase: 'registry_index_verify',
      code: 'REGISTRY_CANONICAL_WIRE_BYTES_INVALID',
    });
    expect(readCurrentPointer).toHaveBeenCalledOnce();
    expect(fetchImmutableBytes).toHaveBeenCalledOnce();
  });

  it('keeps an immutable fetch failure as the cause of a fixed message without retrying', async () => {
    const chain = await createSignedChain();
    const readCurrentPointer = chainPointerReader(chain);
    const providerError = new Error(`private provider failure for ${chain.indexUrl}`);
    const fetchImmutableBytes = vi.fn<MaterializedRegistryByteFetcher>(async () => {
      throw providerError;
    });
    const load = createMaterializedRegistryReader({
      readCurrentPointer,
      fetchImmutableBytes,
      builtInTrustRoot: trustRoot(chain.rawPublicKey),
    });

    const error = await load().catch((caught: unknown) => caught);

    expect(error).toMatchObject(unavailableRegistryFailure);
    expect(error).toHaveProperty('cause', providerError);
    expect(readWorkshopFailurePhase(error)).toMatchObject({
      phase: 'registry_index_read',
      classification: 'unknown',
    });
    expect(readCurrentPointer).toHaveBeenCalledOnce();
    expect(fetchImmutableBytes).toHaveBeenCalledOnce();
  });

  describe('verified ReleaseDocument evidence', () => {
    // The reader keeps what `verify` returns; its shape is the release reader's concern.
    const releaseDocument = (version: string) => Object.freeze({ version }) as unknown as ReleaseDocument;
    const release = (version: string, byteLength = 64) => ({ packageId: 'dlc:daoyuan.cloud_guest', version, byteLength });

    function countedVerify(version: string) {
      const verify = vi.fn(() => releaseDocument(version));
      return { verify, effect: Effect.sync(verify) };
    }

    async function readerFor(
      chains: readonly Awaited<ReturnType<typeof createSignedChain>>[],
      verifiedSnapshotCache?: false | Readonly<{ maxEntries: number; maxCanonicalBytes: number }>,
    ) {
      const pointers = [...chains.map((chain) => chain.descriptorBytes)];
      let current = pointers[0]!;
      const reader = createMaterializedRegistryReader({
        readCurrentPointer: async () => current,
        fetchImmutableBytes: async (url) => {
          const chain = chains.find((candidate) => candidate.indexUrl === url);
          if (!chain) throw new Error('unexpected source');
          return chain.indexBytes;
        },
        builtInTrustRoot: {
          trustDomain: 'preview',
          contentBaseUrl,
          keys: chains.map((chain) => ({ keyId: chain.descriptor.signature.keyId, rawPublicKey: chain.rawPublicKey })),
        },
        ...(verifiedSnapshotCache === undefined ? {} : { verifiedSnapshotCache }),
      });
      return { reader, select: (index: number) => { current = pointers[index]!; } };
    }

    const reuse = (
      reader: Awaited<ReturnType<typeof readerFor>>['reader'],
      snapshot: MaterializedRegistrySnapshot,
      version: string,
      effect: Effect.Effect<ReleaseDocument>,
      byteLength?: number,
    ) => runPromise(reader.releaseDocuments.reuse(snapshot, release(version, byteLength), effect));

    it('verifies one release once while its exact snapshot stays cached', async () => {
      const { reader } = await readerFor([await createSignedChain()]);
      const counted = countedVerify('1.2.0');
      const documents = [];
      for (let lookup = 0; lookup < 4; lookup += 1) {
        documents.push(await reuse(reader, await reader(), '1.2.0', counted.effect));
      }
      expect(counted.verify).toHaveBeenCalledOnce();
      expect(new Set(documents).size).toBe(1);

      // Another release of the same snapshot is its own evidence.
      const other = countedVerify('1.3.0');
      await expect(reuse(reader, await reader(), '1.3.0', other.effect)).resolves.toEqual({ version: '1.3.0' });
      expect(other.verify).toHaveBeenCalledOnce();
    });

    it('never reuses a document for a snapshot it does not hold', async () => {
      const { reader } = await readerFor([await createSignedChain()]);
      const snapshot = await reader();
      const counted = countedVerify('1.2.0');
      await reuse(reader, snapshot, '1.2.0', counted.effect);
      // A structurally equal snapshot is not the verified one.
      await reuse(reader, { ...snapshot }, '1.2.0', counted.effect);
      await reuse(reader, { ...snapshot }, '1.2.0', counted.effect);
      expect(counted.verify).toHaveBeenCalledTimes(3);

      const { reader: uncached } = await readerFor([await createSignedChain()], false);
      const uncachedSnapshot = await uncached();
      const withoutCache = countedVerify('1.2.0');
      await reuse(uncached, uncachedSnapshot, '1.2.0', withoutCache.effect);
      await reuse(uncached, uncachedSnapshot, '1.2.0', withoutCache.effect);
      expect(withoutCache.verify).toHaveBeenCalledTimes(2);
    });

    it('keeps no failure and recovers on the next read', async () => {
      const { reader } = await readerFor([await createSignedChain()]);
      const snapshot = await reader();
      const failure = new Error('verification failed');
      const failing = vi.fn(() => Effect.fail(failure));
      await expect(runPromise(reader.releaseDocuments.reuse(snapshot, release('1.2.0'), Effect.suspend(failing))))
        .rejects.toBe(failure);
      const counted = countedVerify('1.2.0');
      await reuse(reader, snapshot, '1.2.0', counted.effect);
      await reuse(reader, snapshot, '1.2.0', counted.effect);
      expect(failing).toHaveBeenCalledOnce();
      expect(counted.verify).toHaveBeenCalledOnce();
    });

    it('verifies again under a changed snapshot and releases documents with an evicted one', async () => {
      const first = await createSignedChain({ generation: '42' });
      const second = await createSignedChain({
        generation: '43',
        signature: { algorithm: 'Ed25519', keyId: 'workshop-preview-reader-v2', value: 'A'.repeat(86) },
      });
      const { reader, select } = await readerFor([first, second], { maxEntries: 1, maxCanonicalBytes: 1024 * 1024 });
      const counted = countedVerify('1.2.0');
      const firstSnapshot = await reader();
      await reuse(reader, firstSnapshot, '1.2.0', counted.effect);
      select(1);
      const secondSnapshot = await reader();
      await reuse(reader, secondSnapshot, '1.2.0', counted.effect);
      expect(counted.verify).toHaveBeenCalledTimes(2);

      // The first generation and its document left together; reading it again verifies both again.
      select(0);
      const reloaded = await reader();
      expect(reloaded).not.toBe(firstSnapshot);
      await reuse(reader, reloaded, '1.2.0', counted.effect);
      await reuse(reader, firstSnapshot, '1.2.0', counted.effect);
      expect(counted.verify).toHaveBeenCalledTimes(4);
    });

    it('fits documents beside their snapshots in one byte budget, evicting documents first', async () => {
      const chain = await createSignedChain();
      const budget = chain.indexBytes.byteLength + 100;
      const { reader } = await readerFor([chain], { maxEntries: 2, maxCanonicalBytes: budget });
      const snapshot = await reader();

      const oversized = countedVerify('9.0.0');
      await reuse(reader, snapshot, '9.0.0', oversized.effect, 101);
      await reuse(reader, snapshot, '9.0.0', oversized.effect, 101);
      expect(oversized.verify).toHaveBeenCalledTimes(2);

      // Overlapping reads of a document that can never be kept do not wait on each other.
      const started: string[] = [];
      let unblock!: () => void;
      const unblocked = new Promise<void>((resolve) => { unblock = resolve; });
      const blockingVerify = (label: string) => Effect.promise(async () => {
        started.push(label);
        await unblocked;
        return releaseDocument('9.0.0');
      });
      const overlapping = Promise.all([
        reuse(reader, snapshot, '9.0.0', blockingVerify('first'), 101),
        reuse(reader, snapshot, '9.0.0', blockingVerify('second'), 101),
      ]);
      await vi.waitFor(() => { expect(started).toEqual(['first', 'second']); });
      unblock();
      await overlapping;

      const older = countedVerify('1.0.0');
      const newer = countedVerify('2.0.0');
      await reuse(reader, snapshot, '1.0.0', older.effect, 60);
      await reuse(reader, snapshot, '2.0.0', newer.effect, 60);
      await reuse(reader, snapshot, '2.0.0', newer.effect, 60);
      await reuse(reader, snapshot, '1.0.0', older.effect, 60);
      expect(newer.verify).toHaveBeenCalledOnce();
      expect(older.verify).toHaveBeenCalledTimes(2);
      // The snapshot itself stayed cached throughout.
      expect(await reader()).toBe(snapshot);
    });
  });
});
