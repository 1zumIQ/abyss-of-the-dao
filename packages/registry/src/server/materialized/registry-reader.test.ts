import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { encodeBase64Url } from '@daoyuan/schema/base64';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  RegistryIndexSchemaVersion,
  createRegistrySnapshotProtectedSignatureBytesV1,
  identifyRegistryIndex,
  encodeRegistryCanonicalJson,
} from '@daoyuan/domain/registry/snapshot';
import {
  registrySnapshotDescriptorWireSchemaV1,
  type RegistrySnapshotDescriptorWireV1,
} from '@daoyuan/domain/registry/authority';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';

import {
  createMaterializedRegistryReader,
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

const contentBaseUrl = 'https://workshop-content.example/';
const keyId = 'workshop-preview-reader-v1';
const utf8Encoder = new TextEncoder();
const unavailableRegistryFailure = {
  name: 'MaterializedRegistryReadError',
  message: 'Materialized Registry is unavailable',
  code: 'MATERIALIZED_REGISTRY_READ_FAILED',
};

const emptyIndex = {
  schemaVersion: 1,
  cardManifests: [],
  packages: [],
} as const;

async function createSignedChain(
  overrides: Partial<RegistrySnapshotDescriptorWireV1> = {},
) {
  const keyPair = await nativeSubtleForTest().generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  );
  if (!('privateKey' in keyPair)) throw new TypeError('Expected an Ed25519 key pair');

  const indexIdentity = await identifyRegistryIndex(emptyIndex);
  const unsignedDescriptor = {
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '42',
    createdAt: '2026-07-20T00:00:00.000Z',
    expiresAt: '2026-07-27T00:00:00.000Z',
    contentBaseUrl,
    indexPath: `workshop-static/registry/v1/indexes/${indexIdentity.sha256}.json`,
    indexSha256: indexIdentity.sha256,
    indexByteLength: indexIdentity.byteLength,
    signature: {
      algorithm: 'Ed25519',
      keyId,
      value: 'A'.repeat(86),
    },
    ...overrides,
  } satisfies RegistrySnapshotDescriptorWireV1;
  const signature = new Uint8Array(await nativeSubtleForTest().sign(
    { name: 'Ed25519' },
    keyPair.privateKey,
    Uint8Array.from(
      createRegistrySnapshotProtectedSignatureBytesV1(unsignedDescriptor).bytes,
    ).buffer,
  ));
  const descriptor = {
    ...unsignedDescriptor,
    signature: {
      ...unsignedDescriptor.signature,
      value: encodeBase64Url(signature),
    },
  } satisfies RegistrySnapshotDescriptorWireV1;
  const rawPublicKey = new Uint8Array(await nativeSubtleForTest().exportKey(
    'raw',
    keyPair.publicKey,
  ));

  return {
    descriptor,
    descriptorBytes: encodeRegistryCanonicalJson(
      registrySnapshotDescriptorWireSchemaV1,
      descriptor,
    ).bytes,
    indexBytes: indexIdentity.bytes,
    indexUrl: `${contentBaseUrl}${descriptor.indexPath}`,
    rawPublicKey,
  } as const;
}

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
      [chain.indexUrl, { cache: 'force-cache' }],
    ]);
    expect(snapshot.descriptor).toEqual(chain.descriptor);
    expect(snapshot.index).toEqual({ ...emptyIndex, schemaVersion: RegistryIndexSchemaVersion, openingDirectory: null });
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.descriptor)).toBe(true);
    expect(Object.isFrozen(snapshot.descriptor.signature)).toBe(true);
    expect(Object.isFrozen(snapshot.index)).toBe(true);
    expect(Object.isFrozen(snapshot.index.packages)).toBe(true);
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
    // A pending timer is a read waiting for another read's lease.
    beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); });
    afterEach(() => { vi.useRealTimers(); });

    // Yields real event-loop turns, never fake time, until `done` holds. Reads
    // verify with real WebCrypto off the event loop, so the bound is wall time:
    // a loaded runner can spend any number of turns before the digest returns.
    async function until(done: () => boolean) {
      const deadline = performance.now() + 10_000;
      while (!done() && performance.now() < deadline) {
        await new Promise((resolve) => { setImmediate(resolve); });
      }
      expect(done()).toBe(true);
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
      });
      return { chain, fetches, fetchImmutableBytes, load };
    }

    it('wait for the reading request instead of fetching the Index again', async () => {
      const { chain, fetches, fetchImmutableBytes, load } = await blockedReader();
      const decodesBefore = indexDecodes.count;

      const first = load();
      await until(() => fetchImmutableBytes.mock.calls.length === 1);
      const second = load();
      await until(() => vi.getTimerCount() === 1);
      expect(fetchImmutableBytes).toHaveBeenCalledOnce();
      fetches[0]!.resolve(chain.indexBytes);
      const firstSnapshot = await first;
      await vi.advanceTimersByTimeAsync(100);

      await expect(second).resolves.toBe(firstSnapshot);
      expect(fetchImmutableBytes).toHaveBeenCalledOnce();
      expect(indexDecodes.count - decodesBefore).toBe(1);
    });

    it('take over at once when the reading request fails', async () => {
      const { chain, fetches, fetchImmutableBytes, load } = await blockedReader();

      const canceled = load().catch((error: unknown) => error);
      await until(() => fetchImmutableBytes.mock.calls.length === 1);
      const concurrent = load();
      await until(() => vi.getTimerCount() === 1);
      fetches[0]!.reject(Object.assign(new Error('synthetic canceled request'), { code: 'ETIMEDOUT' }));
      await expect(canceled).resolves.toMatchObject(unavailableRegistryFailure);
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
      await until(() => vi.getTimerCount() === 1);
      // Well past any lease: the first request's I/O is treated as stranded.
      await vi.advanceTimersByTimeAsync(60_000);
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
      // Mutate the provider's original buffer too: the cache must own its bytes.
      currentBytes.fill(0);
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
    const unknownSchemaBytes = utf8Encoder.encode(requireCanonicalJson({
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
    const wrongIndex = utf8Encoder.encode(requireCanonicalJson({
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
});
