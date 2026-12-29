import { deferred } from '../../testing/deferred';
import { contentBaseUrl, createSignedChain, keyId, sha256 } from '../../testing/signed-snapshot';
import { describe, expect, it, vi } from 'vitest';
import { createVirtualTimers, type VirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { encodeBase64Url } from '@daoyuan/schema/base64';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import {
  RegistrySnapshotFreshnessError,
  encodeRegistryCanonicalJson,
  registryIndexWireSchemaV4,
} from '@daoyuan/domain/registry/snapshot';
import {
  registrySnapshotDescriptorWireSchemaV1,
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
} from '@daoyuan/domain/registry/authority';
import { dymodPublicKeyRegistryCodec } from '@daoyuan/domain/dymod/key-registry';
import { WorkshopRegistrySnapshotUnavailableError } from '@daoyuan/domain/registry/consumer-failure';

import {
  workshopRegistryLkgPointerCodec,
  type WorkshopRegistryCache,
  type WorkshopRegistryCacheError,
  type WorkshopRegistryCacheStorage,
} from './lkg-cache';
import {
  NETWORK_DEADLINE_MS,
  acceptWorkshopRegistrySnapshotBytesValue,
  createWorkshopRegistrySnapshotClient,
  type WorkshopRegistryFetch,
} from './snapshot-client';
import {
  WORKSHOP_REGISTRY_BUILD_TRUST_ENVIRONMENT_VARIABLES,
  decodeWorkshopRegistryBuildTrustRootConstants,
  getWorkshopRegistryBuildTrustRoot,
} from './trust-root';

const currentUrl = 'https://workshop.example/workshop-static/registry/v1/current.json';
const observedAt = Date.parse('2026-07-20T12:00:00.000Z');
const utf8Encoder = new TextEncoder();

type SignedChain = Awaited<ReturnType<typeof createSignedChain>>;
type Descriptor = SignedChain['descriptor'];
type BuildTrustFixture = Pick<Descriptor, 'trustDomain' | 'contentBaseUrl'> & {
  keys: readonly { keyId: string; rawPublicKey: Uint8Array }[];
};

type StoredResponse = Readonly<{
  status: number;
  headers: Record<string, string>;
  body: Uint8Array;
}>;

class MemoryRegistryCache implements WorkshopRegistryCache {
  readonly entries = new Map<string, StoredResponse>();
  readonly operations: string[] = [];

  async match(request: Request): Promise<Response | undefined> {
    this.operations.push(`match:${request.url}`);
    const stored = this.entries.get(request.url);
    if (!stored) return undefined;
    return new Response(Uint8Array.from(stored.body).buffer, {
      status: stored.status,
      headers: stored.headers,
    });
  }

  async put(request: Request, response: Response): Promise<void> {
    this.operations.push(`put:${request.url}`);
    this.entries.set(request.url, Object.freeze({
      status: response.status,
      headers: Object.fromEntries(response.headers.entries()),
      body: new Uint8Array(await response.arrayBuffer()),
    }));
  }

  async delete(request: Request): Promise<boolean> {
    this.operations.push(`delete:${request.url}`);
    return this.entries.delete(request.url);
  }

  async keys(): Promise<readonly Request[]> {
    this.operations.push('keys');
    return Array.from(this.entries.keys(), (url) => new Request(url));
  }

  replaceBody(url: string, body: Uint8Array): void {
    const stored = this.entries.get(url);
    if (!stored) throw new TypeError(`Unknown cache URL: ${url}`);
    this.entries.set(url, Object.freeze({ ...stored, body: Uint8Array.from(body) }));
  }

  moveEntry(previousUrl: string, nextUrl: string, body: Uint8Array): void {
    const stored = this.entries.get(previousUrl);
    if (!stored) throw new TypeError(`Unknown cache URL: ${previousUrl}`);
    this.entries.delete(previousUrl);
    this.entries.set(nextUrl, Object.freeze({ ...stored, body: Uint8Array.from(body) }));
  }
}

class MemoryRegistryCacheStorage implements WorkshopRegistryCacheStorage {
  readonly cachesByName = new Map<string, MemoryRegistryCache>();

  async open(cacheName: string): Promise<MemoryRegistryCache> {
    let cache = this.cachesByName.get(cacheName);
    if (!cache) {
      cache = new MemoryRegistryCache();
      this.cachesByName.set(cacheName, cache);
    }
    return cache;
  }

  onlyCache(): MemoryRegistryCache {
    const caches = [...this.cachesByName.values()];
    if (caches.length !== 1) throw new TypeError('Expected exactly one Registry cache');
    return caches[0]!;
  }
}

class BlockingRegistryCacheStorage implements WorkshopRegistryCacheStorage {
  readonly writeStarted: Promise<void>;
  private readonly markWriteStarted: () => void;
  private readonly cache = new MemoryRegistryCache();

  constructor() {
    let markWriteStarted: () => void = () => undefined;
    this.writeStarted = new Promise((resolve) => {
      markWriteStarted = () => resolve();
    });
    this.markWriteStarted = markWriteStarted;
  }

  async open(): Promise<WorkshopRegistryCache> {
    const cache = this.cache;
    const markWriteStarted = this.markWriteStarted;
    return {
      match: (request) => cache.match(request),
      delete: (request) => cache.delete(request),
      keys: () => cache.keys(),
      async put() {
        markWriteStarted();
        await new Promise<void>(() => undefined);
      },
    };
  }
}

function trustRoot(
  chain: SignedChain,
  overrides: Partial<BuildTrustFixture> = {},
): BuildTrustFixture {
  return {
    trustDomain: 'preview',
    contentBaseUrl,
    keys: [{ keyId, rawPublicKey: chain.rawPublicKey }],
    ...overrides,
  };
}

function bodyResponse(
  bytes: Uint8Array,
  options: Readonly<{ etag?: string; status?: number }> = {},
): Response {
  return new Response(Uint8Array.from(bytes).buffer, {
    status: options.status ?? 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...(options.etag ? { ETag: options.etag } : {}),
    },
  });
}

function chainFetch(
  chain: SignedChain,
): ReturnType<typeof vi.fn<WorkshopRegistryFetch>> {
  return vi.fn<WorkshopRegistryFetch>(async (input) => {
    const url = input.toString();
    if (url === currentUrl) {
      return bodyResponse(chain.descriptorBytes, { etag: chain.currentEtag });
    }
    if (url === chain.indexUrl) return bodyResponse(chain.indexBytes);
    throw new Error(`Unexpected Registry URL: ${url}`);
  });
}

function installBuildTrustRoot(root: BuildTrustFixture): void {
  const publicKeyRegistryJson = dymodPublicKeyRegistryCodec.encodeJson({
    trustDomain: root.trustDomain,
    keys: Object.fromEntries(root.keys.map((key) => [
      key.keyId,
      {
        algorithm: 'Ed25519' as const,
        format: 'raw' as const,
        encoding: 'base64url' as const,
        value: encodeBase64Url(key.rawPublicKey),
      },
    ])),
  });
  vi.stubEnv(
    WORKSHOP_REGISTRY_BUILD_TRUST_ENVIRONMENT_VARIABLES.publicKeyRegistry,
    publicKeyRegistryJson,
  );
  vi.stubEnv(
    WORKSHOP_REGISTRY_BUILD_TRUST_ENVIRONMENT_VARIABLES.contentBaseUrl,
    root.contentBaseUrl,
  );
}

function createClient(
  chain: SignedChain,
  options: Readonly<{
    fetch?: WorkshopRegistryFetch;
    storage?: WorkshopRegistryCacheStorage | null;
    root?: BuildTrustFixture;
    now?: () => number;
    clock?: VirtualTimers;
    onCacheFailure?: (failure: WorkshopRegistryCacheError) => void;
  }> = {},
) {
  installBuildTrustRoot(options.root ?? trustRoot(chain));
  return createWorkshopRegistrySnapshotClient({
    currentUrl,
    fetch: options.fetch ?? chainFetch(chain),
    cacheStorage: options.storage,
    ...(options.onCacheFailure === undefined ? {} : { onCacheFailure: options.onCacheFailure }),
    now: options.now ?? (() => observedAt),
    ...(options.clock === undefined ? {} : { timers: options.clock.port }),
  });
}

/** Virtual timers for the network deadline; time moves only when a test advances it. */
const virtualClock = (): VirtualTimers => createVirtualTimers();

/** Valid Index bytes other than the default chain's. */
function otherIndexBytes(): Uint8Array {
  return utf8Encoder.encode(canonicalizeJson({
    schemaVersion: 4, cardManifests: [], packages: [], openingDirectory: { sha256: 'a'.repeat(64), byteLength: 128 },
  }));
}

function cachedPointer(cache: MemoryRegistryCache) {
  const [, stored] = [...cache.entries].find(([url]) => url.endsWith('/current.json'))!;
  return workshopRegistryLkgPointerCodec.decodeJson(new TextDecoder().decode(stored.body)).data;
}

/** Cache Storage whose first read never answers. */
class StalledRegistryCacheStorage implements WorkshopRegistryCacheStorage {
  open(): Promise<WorkshopRegistryCache> {
    return new Promise(() => undefined);
  }
}

async function awaitLkgPersisted(storage: MemoryRegistryCacheStorage): Promise<void> {
  await vi.waitFor(() => {
    expect(storage.onlyCache().entries.size).toBe(3);
  });
}

describe('Workshop browser Registry snapshot acceptance', () => {
  it.each([
    { stage: 'descriptor', status: 503, length: undefined, reason: 'DESCRIPTOR_SOURCE_UNAVAILABLE' },
    { stage: 'index', status: 503, length: undefined, reason: 'INDEX_SOURCE_UNAVAILABLE' },
    { stage: 'descriptor', status: 200, length: 'invalid', reason: 'DESCRIPTOR_RESPONSE_INVALID' },
    { stage: 'index', status: 200, length: 'invalid', reason: 'INDEX_RESPONSE_INVALID' },
    { stage: 'descriptor', status: 200, length: String(REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES + 1), reason: 'DESCRIPTOR_RESPONSE_INVALID' },
    { stage: 'index', status: 200, length: String(REGISTRY_INDEX_MAX_CANONICAL_BYTES + 1), reason: 'INDEX_RESPONSE_INVALID' },
  ])('releases a rejected $stage body at status $status and length $length', async ({ stage, status, length, reason }) => {
    const chain = await createSignedChain();
    // Transport cleanup may never settle; rejection must still reach the caller.
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const rejected = new Response(new ReadableStream({ cancel }), {
      status,
      headers: length ? { 'Content-Length': length } : undefined,
    });
    const client = createClient(chain, {
      storage: null,
      fetch: async (input) => stage === 'index' && input.toString() === currentUrl
        ? bodyResponse(chain.descriptorBytes)
        : rejected,
    });
    await expect(client.load()).rejects.toMatchObject({ reason });
    expect(cancel).toHaveBeenCalledOnce();
    client.dispose?.();
  });

  it('preserves an Index digest execution fault without blaming content integrity', async () => {
    const chain = await createSignedChain();
    const client = createClient(chain, { storage: null });
    const cause = new DOMException('private digest failure', 'OperationError');
    const digest = nativeSubtleForTest().digest.bind(nativeSubtleForTest());
    const spy = vi.spyOn(nativeSubtleForTest(), 'digest').mockImplementation((algorithm, bytes) => {
      const hashed = ArrayBuffer.isView(bytes)
        ? Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        : Buffer.from(bytes);
      if (hashed.equals(Buffer.from(chain.indexBytes))) return Promise.reject(cause);
      return digest(algorithm, bytes);
    });
    try {
      await expect(client.load()).rejects.toMatchObject({ reason: 'CRYPTO_OPERATION_FAILED', cause: { cause } });
    } finally {
      spy.mockRestore();
    }
  });

  it('verifies the signed chain without Web Crypto on insecure Tavern hosts', async () => {
    const chain = await createSignedChain();
    const client = createClient(chain, { storage: null });
    vi.stubGlobal('crypto', undefined);
    try {
      await expect(client.load()).resolves.toMatchObject({ source: 'current' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('accepts one complete signed generation and fixes the handle for the tab session', async () => {
    const chain = await createSignedChain();
    const fetchRegistry = chainFetch(chain);
    const storage = new MemoryRegistryCacheStorage();
    const client = createClient(chain, { fetch: fetchRegistry, storage });

    const firstLoad = client.load();
    const secondLoad = client.load();
    const first = await firstLoad;
    const second = await secondLoad;
    const thirdLoad = client.load();

    expect(secondLoad).toBe(firstLoad);
    expect(thirdLoad).toBe(firstLoad);
    expect(second).toBe(first);
    expect(first.source).toBe('current');
    expect(first.handle.identity).toEqual({
      trustDomain: 'preview',
      generation: '42',
      indexSha256: chain.descriptor.indexSha256,
    });
    expect(first.handle.isFreshAt(observedAt)).toBe(true);
    expect(first.handle.isFreshAt(Date.parse(chain.descriptor.expiresAt))).toBe(false);
    const descriptorBytes = first.handle.copyDescriptorBytes();
    const indexBytes = first.handle.copyIndexBytes();
    descriptorBytes[0] = descriptorBytes[0]! ^ 0xff;
    indexBytes[0] = indexBytes[0]! ^ 0xff;
    expect(first.handle.copyDescriptorBytes()).toEqual(chain.descriptorBytes);
    expect(first.handle.copyIndexBytes()).toEqual(chain.indexBytes);
    expect(fetchRegistry).toHaveBeenCalledTimes(2);

    const workerAccepted = await acceptWorkshopRegistrySnapshotBytesValue({
      descriptorBytes: first.handle.copyDescriptorBytes(),
      indexBytes: first.handle.copyIndexBytes(),
      observedAtEpochMilliseconds: observedAt,
    });
    expect(workerAccepted.handle.identity).toEqual(first.handle.identity);
    expect(workerAccepted.descriptor).toEqual(first.handle.descriptor);
    expect(workerAccepted.index.current).toEqual(first.handle.index);
    await expect(acceptWorkshopRegistrySnapshotBytesValue({
      descriptorBytes: new Uint8Array(64 * 1_024 + 1),
      indexBytes: first.handle.copyIndexBytes(),
      observedAtEpochMilliseconds: observedAt,
    })).rejects.toBeInstanceOf(WorkshopRegistrySnapshotUnavailableError);
    await expect(acceptWorkshopRegistrySnapshotBytesValue({
      descriptorBytes: first.handle.copyDescriptorBytes(),
      indexBytes: first.handle.copyIndexBytes(),
      observedAtEpochMilliseconds: Date.parse(chain.descriptor.expiresAt),
    })).rejects.toEqual(
      new RegistrySnapshotFreshnessError('REGISTRY_SNAPSHOT_EXPIRED'),
    );
  });

  it.each(['fetch', 'body'] as const)('keeps an active %s cancellation unreportable when its client is disposed', async (phase) => {
    const chain = await createSignedChain();
    let capturedSignal: AbortSignal | undefined;
    let readingBody = false;
    const fetchRegistry = vi.fn<WorkshopRegistryFetch>(
      async (_input, init) => {
        capturedSignal = init?.signal ?? undefined;
        if (phase === 'body') return new Response(new ReadableStream<Uint8Array>({
          start(controller) { controller.enqueue(new Uint8Array([1])); },
          pull() { readingBody = true; },
        }));
        return new Promise<Response>((_resolve, reject) => {
          capturedSignal?.addEventListener(
            'abort',
            () => reject(new DOMException('aborted', 'AbortError')),
            { once: true },
          );
        });
      },
    );
    const client = createClient(chain, {
      fetch: fetchRegistry,
      storage: null,
    });
    const loading = client.load();
    const rejected = expect(loading).rejects.toMatchObject({ reason: 'SNAPSHOT_ABORTED' });
    await vi.waitFor(() => expect(capturedSignal).toBeInstanceOf(AbortSignal));
    if (phase === 'body') await vi.waitFor(() => expect(readingBody).toBe(true));

    client.dispose?.();

    expect(capturedSignal?.aborted).toBe(true);
    await rejected;
  });

  it('coalesces each attempt, retries after failure, and pins the first success', async () => {
    const chain = await createSignedChain();
    let currentAttempts = 0;
    const fetchRegistry = vi.fn<WorkshopRegistryFetch>(async (input) => {
      const url = input.toString();
      if (url === currentUrl) {
        currentAttempts += 1;
        if (currentAttempts === 1) throw new TypeError('temporarily offline');
        return bodyResponse(chain.descriptorBytes, { etag: chain.currentEtag });
      }
      if (url === chain.indexUrl) return bodyResponse(chain.indexBytes);
      throw new Error(`Unexpected Registry URL: ${url}`);
    });
    const client = createClient(chain, { fetch: fetchRegistry, storage: null });

    const failedFirst = client.load();
    const failedSecond = client.load();
    expect(failedSecond).toBe(failedFirst);
    await expect(failedFirst).rejects.toBeInstanceOf(
      WorkshopRegistrySnapshotUnavailableError,
    );
    await expect(failedFirst).rejects.toMatchObject({
      reason: 'DESCRIPTOR_SOURCE_UNAVAILABLE',
    });

    const retryFirst = client.load();
    const retrySecond = client.load();
    expect(retryFirst).not.toBe(failedFirst);
    expect(retrySecond).toBe(retryFirst);
    const accepted = await retryFirst;

    expect(client.load()).toBe(retryFirst);
    expect(accepted.handle.identity).toEqual({
      trustDomain: 'preview',
      generation: '42',
      indexSha256: chain.descriptor.indexSha256,
    });
    expect(fetchRegistry).toHaveBeenCalledTimes(3);
  });

  it('writes immutable descriptor and Index bytes before switching the versioned LKG pointer', async () => {
    const chain = await createSignedChain();
    const storage = new MemoryRegistryCacheStorage();
    await createClient(chain, { storage }).load();
    await awaitLkgPersisted(storage);

    const cache = storage.onlyCache();
    const putOperations = cache.operations.filter((operation) => operation.startsWith('put:'));
    expect(putOperations).toHaveLength(3);
    expect(putOperations[0]).toContain('/descriptors/');
    expect(putOperations[1]).toContain('/indexes/');
    expect(putOperations[2]!.endsWith('/current.json')).toBe(true);
    expect([...cache.entries.keys()].join('\n')).not.toMatch(
      /local|snapshot-file|actual|proposed|character-card/iu,
    );
  });

  it('reuses the verified LKG when current is unchanged, without any conditional header', async () => {
    const chain = await createSignedChain();
    const storage = new MemoryRegistryCacheStorage();
    await createClient(chain, { storage }).load();
    await awaitLkgPersisted(storage);

    const fetchRegistry = chainFetch(chain);
    const acceptance = await createClient(chain, { fetch: fetchRegistry, storage }).load();

    expect(acceptance.source).toBe('current');
    // The unchanged descriptor is reused by content address, so only the
    // current pointer is fetched and never the Index again.
    expect(fetchRegistry).toHaveBeenCalledTimes(1);
    expect(fetchRegistry.mock.calls[0]![0].toString()).toBe(currentUrl);
    // The client never emits an external conditional header: a 304 would
    // require the browser HTTP cache to materialize its body.
    const headers = new Headers(fetchRegistry.mock.calls[0]![1]?.headers);
    expect(headers.get('if-none-match')).toBeNull();
    expect(headers.get('if-modified-since')).toBeNull();
  });

  it('requests the descriptor immediately and skips the Index if disposed during the cache read', async () => {
    const chain = await createSignedChain();
    const fetchRegistry = chainFetch(chain);
    const storage = new StalledRegistryCacheStorage();
    const open = vi.spyOn(storage, 'open');
    const client = createClient(chain, { fetch: fetchRegistry, storage });
    const loading = client.load();
    const cancelled = expect(loading).rejects.toMatchObject({ reason: 'SNAPSHOT_ABORTED' });

    await vi.waitFor(() => expect(open).toHaveBeenCalled());

    client.dispose?.();
    await cancelled;
    expect(fetchRegistry).toHaveBeenCalledTimes(1);
    expect(fetchRegistry.mock.calls[0]![0].toString()).toBe(currentUrl);
  });

  it('does not read the old Index body when current names another one', async () => {
    const chain = await createSignedChain();
    const storage = new MemoryRegistryCacheStorage();
    await createClient(chain, { storage }).load();
    await awaitLkgPersisted(storage);
    const changed = await createSignedChain({ generation: '43' }, otherIndexBytes(), chain.keyPair);
    storage.onlyCache().operations.length = 0;
    const digest = vi.spyOn(nativeSubtleForTest(), 'digest');

    try {
      const acceptance = await createClient(chain, { fetch: chainFetch(changed), storage }).load();
      expect(acceptance).toMatchObject({ source: 'current', handle: { identity: { generation: '43' } } });
      const hashed = digest.mock.calls.map(([, bytes]) => (
        ArrayBuffer.isView(bytes) ? Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) : Buffer.from(bytes)
      ));
      expect(storage.onlyCache().operations.filter(op => op.startsWith('match:') && op.includes('/indexes/'))).toEqual([]);
      expect(hashed.filter((bytes) => bytes.equals(Buffer.from(chain.indexBytes)))).toHaveLength(0);
      expect(hashed.filter((bytes) => bytes.equals(Buffer.from(changed.indexBytes)))).toHaveLength(1);
    } finally { digest.mockRestore(); }
  });

  it('accepts a new generation without waiting for a stalled recovery copy', async () => {
    const chain = await createSignedChain();
    const storage = new MemoryRegistryCacheStorage();
    await createClient(chain, { storage }).load();
    await awaitLkgPersisted(storage);
    const changed = await createSignedChain({ generation: '43' }, otherIndexBytes(), chain.keyPair);
    const clock = virtualClock();
    const cache = storage.onlyCache();
    const heldLocks = { held: false, refused: 0 };
    const lockedStorage: WorkshopRegistryCacheStorage = {
      open: (name) => storage.open(name),
      async runExclusive(_name, task) {
        if (heldLocks.held) {
          heldLocks.refused += 1;
          throw new Error('lock held');
        }
        heldLocks.held = true;
        try { return await task(); } finally { heldLocks.held = false; }
      },
    };
    const match = cache.match.bind(cache);
    const recoveryRead = deferred<void>();
    const interrupted = deferred<void>();
    cache.match = (request) => request.url.includes('/indexes/')
      ? Promise.resolve(new Response(new ReadableStream({
          pull() { recoveryRead.resolve(); },
          cancel() { interrupted.resolve(); },
        })))
      : match(request);
    const newIndex = deferred<Response>();
    const fetching = deferred<void>();
    const loading = createClient(chain, {
      clock, storage: lockedStorage,
      fetch: async url => {
        if (url.toString() === currentUrl) return bodyResponse(changed.descriptorBytes);
        fetching.resolve();
        return newIndex.promise;
      },
    }).load();
    await fetching.promise;
    clock.advance(NETWORK_DEADLINE_MS / 2);
    await recoveryRead.promise;
    newIndex.resolve(bodyResponse(changed.indexBytes));
    await expect(loading).resolves.toMatchObject({ source: 'current', handle: { identity: { generation: '43' } } });
    await interrupted.promise;
    expect(clock.pending()).toBe(0);
    // The write waits for the interrupted read, which held the cache lock.
    await vi.waitFor(() => expect(cachedPointer(cache)).toMatchObject({ indexSha256: changed.descriptor.indexSha256 }));
    expect(heldLocks.refused).toBe(0);
  });

  it.each([
    ['serves', false],
    ['reports a corrupt', true],
  ] as const)('%s cached copy when both timers are overdue after a suspended load', async (_, corrupt) => {
    const chain = await createSignedChain();
    const storage = new MemoryRegistryCacheStorage();
    await createClient(chain, { storage }).load();
    await awaitLkgPersisted(storage);
    const cache = storage.onlyCache();
    if (corrupt) cache.replaceBody([...cache.entries.keys()].find((url) => url.includes('/indexes/'))!, otherIndexBytes());
    const clock = virtualClock();
    const onCacheFailure = vi.fn();
    const fetchRegistry = vi.fn<WorkshopRegistryFetch>(() => new Promise<Response>(() => undefined));
    const loading = createClient(chain, { clock, storage, fetch: fetchRegistry, onCacheFailure }).load()
      .then(({ source }) => source, () => 'failed');
    await vi.waitFor(() => expect(fetchRegistry).toHaveBeenCalled());

    clock.advance(NETWORK_DEADLINE_MS);

    await expect(loading).resolves.toBe(corrupt ? 'failed' : 'last-known-good');
    expect(onCacheFailure.mock.calls.map(([failure]) => failure.reason)).toEqual(corrupt ? ['cache-unverified'] : []);
    expect(clock.pending()).toBe(0);
  });

  it.each(['present', 'evicted'] as const)('rewrites the Index on descriptor renewal only if evicted (%s)', async (state) => {
    const chain = await createSignedChain();
    const storage = new MemoryRegistryCacheStorage();
    await createClient(chain, { storage }).load();
    await awaitLkgPersisted(storage);
    const renewed = await createSignedChain({ generation: '43' }, undefined, chain.keyPair);
    const fetchRegistry = chainFetch(renewed);
    const cache = storage.onlyCache();
    const indexKey = [...cache.entries.keys()].find((url) => url.includes('/indexes/'))!;
    cache.operations.length = 0;
    if (state === 'evicted') {
      // Cache Storage can lose the object after handing out its response.
      const match = cache.match.bind(cache);
      cache.match = async (request) => {
        const response = await match(request);
        if (request.url === indexKey) cache.entries.delete(indexKey);
        return response;
      };
    }

    const acceptance = await createClient(chain, { fetch: fetchRegistry, storage }).load();

    expect(acceptance).toMatchObject({ source: 'current', handle: { identity: { generation: '43' } } });
    expect(fetchRegistry.mock.calls.map(([input]) => input.toString())).toEqual([currentUrl]);
    await vi.waitFor(() => expect(cachedPointer(storage.onlyCache())).toMatchObject({
      descriptorSha256: renewed.descriptorSha256, indexSha256: renewed.descriptor.indexSha256,
    }));
    expect(cache.operations.includes(`put:${indexKey}`)).toBe(state === 'evicted');
    expect(cache.entries.get(indexKey)?.body).toEqual(chain.indexBytes);
  });

  it('fetches the current Index and repairs the cache when the cached bytes are not that Index', async () => {
    const chain = await createSignedChain();
    const storage = new MemoryRegistryCacheStorage();
    await createClient(chain, { storage }).load();
    await awaitLkgPersisted(storage);
    const cache = storage.onlyCache();
    const indexKey = [...cache.entries.keys()].find((url) => url.includes('/indexes/'))!;
    cache.replaceBody(indexKey, otherIndexBytes());
    const onCacheFailure = vi.fn();
    const fetchRegistry = chainFetch(chain);

    const acceptance = await createClient(chain, { fetch: fetchRegistry, storage, onCacheFailure }).load();

    expect(acceptance.source).toBe('current');
    expect(acceptance.handle.copyIndexBytes()).toEqual(chain.indexBytes);
    expect(fetchRegistry).toHaveBeenCalledTimes(2);
    expect(onCacheFailure).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ reason: 'cache-unverified' }));
    await vi.waitFor(() => expect(cache.entries.get(indexKey)!.body).toEqual(chain.indexBytes));
  });

  it('gives up on a stalled cache read at the network deadline', async () => {
    const chain = await createSignedChain();
    const clock = virtualClock();
    const fetchRegistry = vi.fn<WorkshopRegistryFetch>(async () => { throw new TypeError('offline'); });
    const loading = createClient(chain, {
      fetch: fetchRegistry, storage: new StalledRegistryCacheStorage(), clock,
    }).load();
    const failed = expect(loading).rejects.toMatchObject({ reason: 'DESCRIPTOR_SOURCE_UNAVAILABLE' });
    await vi.waitFor(() => expect(fetchRegistry).toHaveBeenCalled());

    // The failed load gives the cached copy a grace period of its own.
    await vi.waitFor(() => expect(clock.pending()).toBe(3));

    clock.advance(NETWORK_DEADLINE_MS);

    await failed;
    expect(clock.pending()).toBe(0);
  });

  it('uses a freshly reverified LKG only when checking current fails', async () => {
    const chain = await createSignedChain();
    const storage = new MemoryRegistryCacheStorage();
    await createClient(chain, { storage }).load();
    await awaitLkgPersisted(storage);
    const unavailableFetch = vi.fn<WorkshopRegistryFetch>(async () => {
      throw new TypeError('offline');
    });

    const acceptance = await createClient(chain, {
      fetch: unavailableFetch,
      storage,
    }).load();

    expect(acceptance).toMatchObject({
      source: 'last-known-good',
      refreshFailure: { reason: 'DESCRIPTOR_SOURCE_UNAVAILABLE', stage: 'descriptor-fetch', cause: { message: 'offline' } },
    });
    expect(acceptance.handle.identity.generation).toBe('42');
    expect(unavailableFetch).toHaveBeenCalledTimes(1);
  });

  it('never extends an LKG beyond its signed expiry while a revalidation stalls', async () => {
    const chain = await createSignedChain();
    const storage = new MemoryRegistryCacheStorage();
    await createClient(chain, { storage }).load();
    await awaitLkgPersisted(storage);
    const times = [
      observedAt,
      Date.parse(chain.descriptor.expiresAt),
      Date.parse(chain.descriptor.expiresAt),
    ];
    const fetchRegistry = vi.fn<WorkshopRegistryFetch>(async () => {
      throw new TypeError('offline after expiry');
    });

    await expect(createClient(chain, {
      fetch: fetchRegistry,
      storage,
      now: () => times.shift() ?? Date.parse(chain.descriptor.expiresAt),
    }).load()).rejects.toBeInstanceOf(WorkshopRegistrySnapshotUnavailableError);
  });

  it('does not trust a cached descriptor whose metadata was rewritten around a bad signature', async () => {
    const chain = await createSignedChain();
    const storage = new MemoryRegistryCacheStorage();
    await createClient(chain, { storage }).load();
    await awaitLkgPersisted(storage);
    const cache = storage.onlyCache();
    const descriptorUrl = [...cache.entries.keys()].find((url) => url.includes('/descriptors/'))!;
    const pointerUrl = [...cache.entries.keys()].find((url) => url.endsWith('/current.json'))!;
    const tamperedDescriptor = {
      ...chain.descriptor,
      signature: {
        ...chain.descriptor.signature,
        value: `${chain.descriptor.signature.value[0] === 'A' ? 'B' : 'A'}${chain.descriptor.signature.value.slice(1)}`,
      },
    };
    const tamperedBytes = encodeRegistryCanonicalJson(
      registrySnapshotDescriptorWireSchemaV1,
      tamperedDescriptor,
    ).bytes;
    const tamperedSha256 = sha256(tamperedBytes);
    const nextDescriptorUrl = descriptorUrl.replace(
      /[0-9a-f]{64}\.json$/u,
      `${tamperedSha256}.json`,
    );
    cache.moveEntry(descriptorUrl, nextDescriptorUrl, tamperedBytes);

    const pointer = workshopRegistryLkgPointerCodec.decodeJson(
      new TextDecoder().decode(cache.entries.get(pointerUrl)!.body),
    ).data;
    cache.replaceBody(pointerUrl, utf8Encoder.encode(
      workshopRegistryLkgPointerCodec.encodeJson({
        ...pointer,
        descriptorSha256: tamperedSha256,
      }),
    ));
    const fetchRegistry = vi.fn<WorkshopRegistryFetch>(async () => {
      throw new TypeError('offline');
    });

    const onCacheFailure = vi.fn();

    await expect(createClient(chain, { fetch: fetchRegistry, storage, onCacheFailure }).load())
      .rejects.toBeInstanceOf(WorkshopRegistrySnapshotUnavailableError);
    expect(fetchRegistry).toHaveBeenCalledTimes(1);
    expect(onCacheFailure).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      reason: 'cache-unverified', cause: expect.objectContaining({ reason: 'DESCRIPTOR_SIGNATURE_INVALID' }),
    }));
  });

  it('degrades to verified network reads when Cache Storage is unavailable', async () => {
    const chain = await createSignedChain();
    const unavailableStorage: WorkshopRegistryCacheStorage = {
      async open() {
        throw new DOMException('Cache disabled', 'SecurityError');
      },
    };

    const onCacheFailure = vi.fn();

    await expect(createClient(chain, { storage: unavailableStorage, onCacheFailure }).load())
      .resolves.toMatchObject({ source: 'current' });
    // The browser refused its storage for the read and for the write; neither is a fault to report.
    await vi.waitFor(() => expect(onCacheFailure).toHaveBeenCalledTimes(2));
    expect(onCacheFailure.mock.calls.map(([failure]) => failure.refusedByBrowser)).toEqual([true, true]);
  });

  it('says that a cached copy was corrupt or could not be written', async () => {
    const chain = await createSignedChain();
    const storage = new MemoryRegistryCacheStorage();
    await createClient(chain, { storage }).load();
    await awaitLkgPersisted(storage);
    const cache = storage.onlyCache();
    cache.replaceBody([...cache.entries.keys()].find((url) => url.endsWith('/current.json'))!, utf8Encoder.encode('{'));
    vi.spyOn(cache, 'put').mockRejectedValue(new TypeError('put failed'));
    const onCacheFailure = vi.fn();

    await expect(createClient(chain, { storage, onCacheFailure }).load()).resolves.toMatchObject({ source: 'current' });

    await vi.waitFor(() => expect(onCacheFailure).toHaveBeenCalledTimes(2));
    expect(onCacheFailure.mock.calls.map(([failure]) => failure.reason)).toEqual(['cache-corrupt', 'cache-write-failed']);
  });

  it('returns a fresh verified snapshot without awaiting best-effort LKG persistence', async () => {
    const chain = await createSignedChain();
    const storage = new BlockingRegistryCacheStorage();
    const expiresAt = Date.parse(chain.descriptor.expiresAt);
    const acceptance = await createClient(chain, {
      storage,
      now: () => expiresAt - 1,
    }).load();

    expect(acceptance.source).toBe('current');
    await storage.writeStarted;
  });

  it.each(['descriptor-fetch', 'index-fetch', 'descriptor-read', 'index-read'] as const)('reports a cold %s timeout with only observed byte counts', async (phase) => {
    const chain = await createSignedChain();
    const readingIndex = phase.startsWith('index');
    const partialBody = phase.endsWith('read');
    const declaredBytes = readingIndex ? chain.indexBytes.byteLength : chain.descriptorBytes.byteLength;
    let readingBody = false;
    const body = () => new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array([1])); },
      pull() { readingBody = true; },
    }), { headers: { 'Content-Length': String(declaredBytes) } });
    const fetchRegistry = vi.fn<WorkshopRegistryFetch>(async (input) => (
      readingIndex && input.toString() === currentUrl
        ? bodyResponse(chain.descriptorBytes)
        : partialBody ? body() : await new Promise<Response>(() => undefined)
    ));
    const clock = virtualClock();
    const outcome = createClient(chain, { fetch: fetchRegistry, storage: null, clock }).load()
      .catch((error: unknown) => error);
    await vi.waitFor(() => expect(fetchRegistry).toHaveBeenCalledTimes(readingIndex ? 2 : 1));
    if (partialBody) await vi.waitFor(() => expect(readingBody).toBe(true));
    clock.advance(NETWORK_DEADLINE_MS);
    const source = readingIndex ? 'INDEX' : 'DESCRIPTOR';
    expect(await outcome).toMatchObject({
      reason: partialBody ? `${source}_TRANSFER_INTERRUPTED` : `${source}_SOURCE_UNAVAILABLE`,
      stage: phase,
      diagnostic: {
        deadlineMs: NETWORK_DEADLINE_MS,
        ...(partialBody ? { bytesRead: 1, declaredBytes } : {}),
        ...(readingIndex ? {
          descriptorBytes: chain.descriptorBytes.byteLength,
          expectedIndexBytes: chain.indexBytes.byteLength,
        } : {}),
      },
    });
    expect((await outcome as WorkshopRegistrySnapshotUnavailableError).diagnostic)
      .not.toHaveProperty('indexBytes');
    if (partialBody) {
      expect(await outcome).toMatchObject({ cause: {
        maximumBytes: readingIndex ? REGISTRY_INDEX_MAX_CANONICAL_BYTES : REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
        declaredBytes,
        bytesRead: 1,
        cause: fetchRegistry.mock.calls.at(-1)?.[1]?.signal?.reason,
      } });
    }
  });

  it.each(['header', 'body'] as const)('preserves %s overflow measurements and its snapshot classification', async (source) => {
    const chain = await createSignedChain();
    const maximumBytes = REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES;
    const oversizedBytes = maximumBytes + 1;
    const failure = await createClient(chain, {
      storage: null,
      fetch: async () => new Response(new Uint8Array(oversizedBytes), {
        headers: source === 'header' ? { 'Content-Length': String(oversizedBytes) } : {},
      }),
    }).load().catch((error: unknown) => error);
    expect(failure).toMatchObject({
      reason: 'DESCRIPTOR_RESPONSE_INVALID',
      cause: { maximumBytes, ...(source === 'header'
        ? { declaredBytes: oversizedBytes }
        : { bytesRead: oversizedBytes }) },
    });
  });

  it.each(['drops', 'ends early'] as const)('names an Index transfer that %s after its 200 an interruption, not invalid content', async (how) => {
    const chain = await createSignedChain();
    const declaredBytes = chain.indexBytes.byteLength;
    const received = chain.indexBytes.slice(0, 5);
    const dropped = new TypeError('network error');
    let pulls = 0;
    const failure = await createClient(chain, {
      storage: null,
      fetch: async (input) => input.toString() === currentUrl
        ? bodyResponse(chain.descriptorBytes)
        : new Response(new ReadableStream<Uint8Array>({
          pull(controller) {
            pulls += 1;
            if (pulls === 1) controller.enqueue(received);
            else if (how === 'drops') controller.error(dropped);
            else controller.close();
          },
        }), { headers: { 'Content-Length': String(declaredBytes) } }),
    }).load().catch((error: unknown) => error);

    expect(failure).toMatchObject({
      component: 'registry_snapshot', reason: 'INDEX_TRANSFER_INTERRUPTED', stage: 'index-read',
      diagnostic: { httpStatus: 200, bytesRead: 5, declaredBytes, expectedIndexBytes: declaredBytes },
    });
    if (how === 'drops') expect(failure).toMatchObject({ cause: { cause: dropped } });
  });

  it('uses the verified LKG when current fetch, body, or a changed Index stalls past one deadline', async () => {
    const chain = await createSignedChain();
    const storage = new MemoryRegistryCacheStorage();
    await createClient(chain, { storage }).load();
    await awaitLkgPersisted(storage);
    // Another Index signed by the same trusted key forces an Index fetch, which
    // stalls below.
    const changedChain = await createSignedChain({ generation: '43' }, otherIndexBytes(), chain.keyPair);
    let currentBodyCanceled = false;
    const stalledCurrentBody = () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chain.descriptorBytes.slice(0, 1));
      },
      cancel() {
        currentBodyCanceled = true;
      },
    }), {
      status: 200,
      headers: { ETag: chain.currentEtag },
    });
    const cases: Array<Readonly<{
      label: string;
      requests: number;
      fetch: WorkshopRegistryFetch;
    }>> = [
      {
        label: 'current fetch',
        requests: 1,
        fetch: async () => await new Promise<Response>(() => undefined),
      },
      {
        label: 'current body',
        requests: 1,
        fetch: async () => stalledCurrentBody(),
      },
      {
        label: 'changed current then Index fetch',
        requests: 2,
        fetch: async (input) => input.toString() === currentUrl
          ? bodyResponse(changedChain.descriptorBytes, {
            etag: changedChain.currentEtag,
          })
          : await new Promise<Response>(() => undefined),
      },
    ];

    for (const testCase of cases) {
      const clock = virtualClock();
      const fetchRegistry = vi.fn<WorkshopRegistryFetch>(testCase.fetch);
      const { operations } = storage.onlyCache();
      operations.length = 0;
      const acceptancePromise = createClient(chain, {
        fetch: fetchRegistry,
        storage,
        clock,
      }).load();
      const acceptanceExpectation = expect(
        acceptancePromise,
        testCase.label,
      ).resolves.toMatchObject({ source: 'last-known-good' });
      await vi.waitFor(() => {
        expect(fetchRegistry, testCase.label).toHaveBeenCalledTimes(testCase.requests);
      });
      clock.advance(NETWORK_DEADLINE_MS / 2);
      // The recovery copy is ready before the network deadline.
      await vi.waitFor(() => expect(operations, testCase.label).toContain('keys'));
      clock.advance(NETWORK_DEADLINE_MS / 2);
      await acceptanceExpectation;
      expect(clock.pending(), testCase.label).toBe(0);
      const signals = fetchRegistry.mock.calls.map(([, init]) => init?.signal);
      expect(signals.every((signal) => signal === signals[0]), testCase.label)
        .toBe(true);
      expect(signals[0]?.aborted, testCase.label).toBe(true);
    }
    await Promise.resolve();
    expect(currentBodyCanceled).toBe(true);
  });

  it('rejects future cache metadata without sending its validator', async () => {
    const chain = await createSignedChain();
    const storage = new MemoryRegistryCacheStorage();
    await createClient(chain, { storage }).load();
    await awaitLkgPersisted(storage);
    const cache = storage.onlyCache();
    const pointerUrl = [...cache.entries.keys()].find((url) => url.endsWith('/current.json'))!;
    const pointer = workshopRegistryLkgPointerCodec.decodeJson(
      new TextDecoder().decode(cache.entries.get(pointerUrl)!.body),
    );
    cache.replaceBody(pointerUrl, utf8Encoder.encode(JSON.stringify({
      schemaVersion: 2,
      data: pointer.data,
    })));
    const fetchRegistry = chainFetch(chain);

    await expect(createClient(chain, { fetch: fetchRegistry, storage }).load())
      .resolves.toMatchObject({ source: 'current' });
    // A rejected pointer must not be re-issued as a validator: the client
    // falls back to an unconditional fetch of the current pointer.
    expect(fetchRegistry.mock.calls[0]![0].toString()).toBe(currentUrl);
  });

  it.each([
    ['unknown key', 'DESCRIPTOR_KEY_UNTRUSTED', (chain: SignedChain) => ({
      keys: [{ keyId: 'another-preview-key', rawPublicKey: chain.rawPublicKey }],
    })],
    ['wrong trust domain', 'DESCRIPTOR_TRUST_MISMATCH', () => ({ trustDomain: 'production' as const })],
  ] as const)('rejects a descriptor with %s', async (_label, reason, overrides) => {
    const chain = await createSignedChain();
    const root = trustRoot(chain, overrides(chain));
    await expect(createClient(chain, { root, storage: null }).load()).rejects.toMatchObject({ reason });
  });

  it.each([
    ['unknown descriptor schema', 'DESCRIPTOR_RESPONSE_INVALID',
      (descriptor: Descriptor) => utf8Encoder.encode(JSON.stringify({ ...descriptor, schemaVersion: 2 }))],
    ['invalid signature', 'DESCRIPTOR_SIGNATURE_INVALID',
      (descriptor: Descriptor) => {
        const { value } = descriptor.signature;
        const signature = { ...descriptor.signature, value: (value[0] === 'A' ? 'B' : 'A') + value.slice(1) };
        return encodeRegistryCanonicalJson(registrySnapshotDescriptorWireSchemaV1, { ...descriptor, signature }).bytes;
      }],
  ] as const)('rejects the descriptor for %s', async (_label, reason, change) => {
    const chain = await createSignedChain();
    const descriptorBytes = change(chain.descriptor);
    const fetch = chainFetch({ ...chain, descriptorBytes, currentEtag: `"${sha256(descriptorBytes)}"` });
    await expect(createClient(chain, { fetch, storage: null }).load()).rejects.toMatchObject({ reason });
  });

  it('rejects an expired signed snapshot', async () => {
    const chain = await createSignedChain({
      createdAt: '2026-07-10T00:00:00.000Z', expiresAt: '2026-07-17T00:00:00.000Z',
    });
    await expect(createClient(chain, { storage: null }).load()).rejects.toMatchObject({ reason: 'DESCRIPTOR_EXPIRED' });
  });

  it('rejects a signed Index with an unknown schema', async () => {
    const index = registryIndexWireSchemaV4.parse({
      schemaVersion: 4, cardManifests: [], packages: [],
      openingDirectory: { sha256: 'a'.repeat(64), byteLength: 128 },
    });
    const chain = await createSignedChain({}, utf8Encoder.encode(canonicalizeJson({ ...index, schemaVersion: 99 })));
    await expect(createClient(chain, { storage: null }).load()).rejects.toMatchObject({ reason: 'INDEX_INTEGRITY_INVALID' });
  });

  it('rejects equal-length Index bytes with the wrong digest', async () => {
    const chain = await createSignedChain();
    const indexBytes = utf8Encoder.encode(new TextDecoder().decode(chain.indexBytes).replace('"schemaVersion":1', '"schemaVersion":2'));
    const fetch = chainFetch({ ...chain, indexBytes });
    await expect(createClient(chain, { fetch, storage: null }).load()).rejects.toMatchObject({ reason: 'INDEX_INTEGRITY_INVALID' });
  });
});

describe('Workshop Registry build trust root constants', () => {
  it('preserves an unavailable browser digest algorithm', async () => {
    const chain = await createSignedChain();
    const client = createClient(chain, { storage: null });
    const mock = vi.spyOn(nativeSubtleForTest(), 'digest')
      .mockRejectedValue(new DOMException('unsupported browser algorithm', 'NotSupportedError'));
    try {
      await expect(client.load()).rejects.toMatchObject({ reason: 'CRYPTO_ALGORITHM_UNSUPPORTED' });
    } finally {
      mock.mockRestore();
    }
  });

  it('verifies the descriptor when browser Ed25519 is unsupported', async () => {
    const chain = await createSignedChain();
    const client = createClient(chain, { storage: null });
    const mock = vi.spyOn(nativeSubtleForTest(), 'importKey')
      .mockRejectedValue(new DOMException('Algorithm: Unrecognized name', 'NotSupportedError'));
    try {
      await expect(client.load()).resolves.toMatchObject({ source: 'current' });
    } finally {
      mock.mockRestore();
    }
  });

  it('decodes only the build-inlined versioned key registry into copied raw keys', async () => {
    const chain = await createSignedChain();
    const publicKeyRegistryJson = dymodPublicKeyRegistryCodec.encodeJson({
      trustDomain: 'preview',
      keys: {
        [keyId]: {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: encodeBase64Url(chain.rawPublicKey),
        },
      },
    });

    const root = decodeWorkshopRegistryBuildTrustRootConstants({
      publicKeyRegistryJson,
      contentBaseUrl,
    });

    expect(root).toMatchObject({ trustDomain: 'preview', contentBaseUrl });
    const key = root.findRawPublicKey(keyId)!;
    expect(key).toEqual(chain.rawPublicKey);
    key.fill(0);
    expect(root.findRawPublicKey(keyId)).toEqual(chain.rawPublicKey);
    expect(root.findRawPublicKey('constructor')).toBeNull();
    expect(() => decodeWorkshopRegistryBuildTrustRootConstants({
      publicKeyRegistryJson: JSON.stringify({
        schemaVersion: 2,
        data: JSON.parse(publicKeyRegistryJson).data,
      }),
      contentBaseUrl,
    })).toThrow(TypeError);

    vi.stubEnv(
      WORKSHOP_REGISTRY_BUILD_TRUST_ENVIRONMENT_VARIABLES.publicKeyRegistry,
      publicKeyRegistryJson,
    );
    vi.stubEnv(
      WORKSHOP_REGISTRY_BUILD_TRUST_ENVIRONMENT_VARIABLES.contentBaseUrl,
      contentBaseUrl,
    );
    try {
      expect(getWorkshopRegistryBuildTrustRoot()).toMatchObject({
        trustDomain: 'preview',
        contentBaseUrl,
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});


describe('Workshop current failure identity', () => {
  const failureId = '69a0ae69-c45e-4e80-9e12-06e81c594f08';

  it.each([failureId, null, 'invalid-id'])('accepts only a valid current response identity (%s)', async (header) => {
    const chain = await createSignedChain();
    const client = createClient(chain, {
      storage: null,
      fetch: async () => new Response(null, {
        status: 503,
        headers: header === null ? {} : { 'X-Workshop-Failure-Id': header },
      }),
    });
    await expect(client.load()).rejects.toMatchObject({
      reason: 'DESCRIPTOR_SOURCE_UNAVAILABLE',
      failureId: header === failureId ? failureId : undefined,
      reportedByServer: header === failureId,
    });
  });

  it('ignores an external Index failure identity', async () => {
    const chain = await createSignedChain();
    const client = createClient(chain, {
      storage: null,
      fetch: async (input) => input.toString() === currentUrl
        ? bodyResponse(chain.descriptorBytes)
        : new Response(null, { status: 503, headers: { 'X-Workshop-Failure-Id': failureId } }),
    });
    await expect(client.load()).rejects.toMatchObject({
      reason: 'INDEX_SOURCE_UNAVAILABLE', failureId: undefined, reportedByServer: false,
    });
  });

  it('keeps constructor provenance when a final owner attaches a local identity', () => {
    const failure = new WorkshopRegistrySnapshotUnavailableError('UNKNOWN');
    failure.failureId = failureId;
    expect(failure.reportedByServer).toBe(false);
    expect(new WorkshopRegistrySnapshotUnavailableError('UNKNOWN', { failureId }).reportedByServer).toBe(true);
  });
});
