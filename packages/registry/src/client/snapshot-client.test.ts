import { describe, expect, it, vi } from 'vitest';
import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { encodeBase64Url } from '@daoyuan/schema/base64';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  createRegistrySnapshotProtectedSignatureBytesV1,
  RegistrySnapshotFreshnessError,
  encodeRegistryCanonicalJson,
  identifyRegistryIndex,
  registryIndexWireSchemaV4,
} from '@daoyuan/domain/registry/snapshot';
import {
  registrySnapshotDescriptorWireSchemaV1,
  type RegistrySnapshotDescriptorWireV1,
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
} from '@daoyuan/domain/registry/authority';
import { dymodPublicKeyRegistryCodec } from '@daoyuan/domain/dymod/key-registry';
import { WorkshopRegistrySnapshotUnavailableError } from '@daoyuan/domain/registry/consumer-failure';

import {
  workshopRegistryLkgPointerCodec,
  type WorkshopRegistryCache,
  type WorkshopRegistryCacheStorage,
} from './lkg-cache';
import {
  NETWORK_DEADLINE_MS,
  acceptWorkshopRegistrySnapshotBytes,
  acceptWorkshopRegistrySnapshotBytesCapability,
  createWorkshopRegistrySnapshotClient,
  readWorkshopRegistryVerifiedSnapshotCapability,
  type WorkshopRegistryFetch,
} from './snapshot-client';
import {
  WORKSHOP_REGISTRY_BUILD_TRUST_ENVIRONMENT_VARIABLES,
  decodeWorkshopRegistryBuildTrustRootConstants,
  getWorkshopRegistryBuildTrustRoot,
  type WorkshopRegistryBuildTrustRoot,
} from './trust-root';

const currentUrl = 'https://workshop.example/workshop-static/registry/v1/current.json';
const contentBaseUrl = 'https://workshop-content.example/';
const keyId = 'workshop-preview-client-v1';
const observedAt = Date.parse('2026-07-20T12:00:00.000Z');
const utf8Encoder = new TextEncoder();

const emptyIndex = {
  schemaVersion: 1,
  cardManifests: [],
  packages: [],
} as const;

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

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await nativeSubtleForTest().digest(
    'SHA-256',
    Uint8Array.from(bytes).buffer,
  );
  return Array.from(new Uint8Array(digest), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('');
}

async function createSignedChain(
  descriptorOverrides: Partial<RegistrySnapshotDescriptorWireV1> = {},
  indexBytesOverride?: Uint8Array,
  signingKeyPair?: CryptoKeyPair,
) {
  const keyPair = signingKeyPair ?? await nativeSubtleForTest().generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  );
  if (!('privateKey' in keyPair)) throw new TypeError('Expected an Ed25519 key pair');

  const indexIdentity = indexBytesOverride
    ? Object.freeze({
      bytes: Uint8Array.from(indexBytesOverride),
      byteLength: indexBytesOverride.byteLength,
      sha256: await sha256(indexBytesOverride),
    })
    : await identifyRegistryIndex(emptyIndex);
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
    ...descriptorOverrides,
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
    signature: { ...unsignedDescriptor.signature, value: encodeBase64Url(signature) },
  } satisfies RegistrySnapshotDescriptorWireV1;
  const descriptorIdentity = encodeRegistryCanonicalJson(
    registrySnapshotDescriptorWireSchemaV1,
    descriptor,
  );
  const descriptorSha256 = await sha256(descriptorIdentity.bytes);
  const rawPublicKey = new Uint8Array(await nativeSubtleForTest().exportKey(
    'raw',
    keyPair.publicKey,
  ));

  return Object.freeze({
    descriptor,
    descriptorBytes: descriptorIdentity.bytes,
    descriptorSha256,
    currentEtag: `"${descriptorSha256}"`,
    indexBytes: indexIdentity.bytes,
    indexUrl: `${contentBaseUrl}${descriptor.indexPath}`,
    rawPublicKey,
    keyPair,
  });
}

function trustRoot(
  chain: Awaited<ReturnType<typeof createSignedChain>>,
  overrides: Partial<WorkshopRegistryBuildTrustRoot> = {},
): WorkshopRegistryBuildTrustRoot {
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
  chain: Awaited<ReturnType<typeof createSignedChain>>,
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

function installBuildTrustRoot(root: WorkshopRegistryBuildTrustRoot): void {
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
  chain: Awaited<ReturnType<typeof createSignedChain>>,
  options: Readonly<{
    fetch?: WorkshopRegistryFetch;
    storage?: WorkshopRegistryCacheStorage | null;
    root?: WorkshopRegistryBuildTrustRoot;
    now?: () => number;
  }> = {},
) {
  installBuildTrustRoot(options.root ?? trustRoot(chain));
  return createWorkshopRegistrySnapshotClient({
    currentUrl,
    fetch: options.fetch ?? chainFetch(chain),
    cacheStorage: options.storage,
    now: options.now ?? (() => observedAt),
  });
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
    expect(Object.isFrozen(first.handle)).toBe(true);
    expect(Object.isFrozen(first.handle.index)).toBe(true);
    expect(first.handle.isFreshAt(observedAt)).toBe(true);
    expect(first.handle.isFreshAt(Date.parse(chain.descriptor.expiresAt))).toBe(false);
    const descriptorBytes = first.handle.copyDescriptorBytes();
    const indexBytes = first.handle.copyIndexBytes();
    descriptorBytes[0] = descriptorBytes[0]! ^ 0xff;
    indexBytes[0] = indexBytes[0]! ^ 0xff;
    expect(first.handle.copyDescriptorBytes()).toEqual(chain.descriptorBytes);
    expect(first.handle.copyIndexBytes()).toEqual(chain.indexBytes);
    expect(first.handle.copyDescriptorBytes()).not.toBe(descriptorBytes);
    expect(first.handle.copyIndexBytes()).not.toBe(indexBytes);
    expect(fetchRegistry).toHaveBeenCalledTimes(2);

    const workerAccepted = await acceptWorkshopRegistrySnapshotBytes({
      descriptorBytes: first.handle.copyDescriptorBytes(),
      indexBytes: first.handle.copyIndexBytes(),
      observedAtEpochMilliseconds: observedAt,
    });
    expect(workerAccepted.identity).toEqual(first.handle.identity);
    expect(workerAccepted).not.toBe(first.handle);
    const capability = await acceptWorkshopRegistrySnapshotBytesCapability({
      descriptorBytes: first.handle.copyDescriptorBytes(),
      indexBytes: first.handle.copyIndexBytes(),
      observedAtEpochMilliseconds: observedAt,
    });
    const capabilityValue = readWorkshopRegistryVerifiedSnapshotCapability(
      capability,
    );
    expect(capabilityValue.handle.identity).toEqual(first.handle.identity);
    expect(capabilityValue.index.current).toEqual(first.handle.index);
    expect(() => readWorkshopRegistryVerifiedSnapshotCapability(
      Object.freeze({ descriptor: capabilityValue.descriptor }),
    )).toThrow(WorkshopRegistrySnapshotUnavailableError);
    await expect(acceptWorkshopRegistrySnapshotBytes({
      descriptorBytes: new Uint8Array(64 * 1_024 + 1),
      indexBytes: first.handle.copyIndexBytes(),
      observedAtEpochMilliseconds: observedAt,
    })).rejects.toBeInstanceOf(WorkshopRegistrySnapshotUnavailableError);
    await expect(acceptWorkshopRegistrySnapshotBytes({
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
    await expect(failedSecond).rejects.toBeInstanceOf(
      WorkshopRegistrySnapshotUnavailableError,
    );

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
    expect([...cache.entries.keys()].sort()).toHaveLength(3);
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

    expect(acceptance.source).toBe('last-known-good');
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
    const tamperedSha256 = await sha256(tamperedBytes);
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

    await expect(createClient(chain, { fetch: fetchRegistry, storage }).load())
      .rejects.toBeInstanceOf(WorkshopRegistrySnapshotUnavailableError);
    expect(fetchRegistry).toHaveBeenCalledTimes(1);
  });

  it('degrades to verified network reads when Cache Storage is unavailable', async () => {
    const chain = await createSignedChain();
    const unavailableStorage: WorkshopRegistryCacheStorage = {
      async open() {
        throw new DOMException('Cache disabled', 'SecurityError');
      },
    };

    await expect(createClient(chain, { storage: unavailableStorage }).load())
      .resolves.toMatchObject({ source: 'current' });
  });

  it('returns a fresh verified snapshot without awaiting best-effort LKG persistence', async () => {
    const chain = await createSignedChain();
    const storage = new BlockingRegistryCacheStorage();
    const expiresAt = Date.parse(chain.descriptor.expiresAt);
    const acceptancePromise = createClient(chain, {
      storage,
      now: () => expiresAt - 1,
    }).load();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const outcome = await Promise.race([
      acceptancePromise,
      new Promise<'timeout'>((resolve) => {
        timeout = setTimeout(() => resolve('timeout'), 100);
      }),
    ]);
    if (timeout) clearTimeout(timeout);

    expect(outcome).not.toBe('timeout');
    expect(outcome).toMatchObject({ source: 'current' });
    await storage.writeStarted;
  });

  it.each(['descriptor-fetch', 'index-fetch', 'descriptor-read', 'index-read'] as const)('reports a cold %s timeout with only observed byte counts', async (phase) => {
    const chain = await createSignedChain();
    const readingIndex = phase.startsWith('index');
    const partialBody = phase.endsWith('read');
    const declaredBytes = readingIndex ? chain.indexBytes.byteLength : chain.descriptorBytes.byteLength;
    const body = () => new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array([1])); },
    }), { headers: { 'Content-Length': String(declaredBytes) } });
    const fetchRegistry = vi.fn<WorkshopRegistryFetch>(async (input) => (
      readingIndex && input.toString() === currentUrl
        ? bodyResponse(chain.descriptorBytes)
        : partialBody ? body() : await new Promise<Response>(() => undefined)
    ));
    vi.useFakeTimers();
    try {
      const outcome = createClient(chain, { fetch: fetchRegistry, storage: null }).load()
        .catch((error: unknown) => error);
      await vi.waitFor(() => expect(fetchRegistry).toHaveBeenCalledTimes(readingIndex ? 2 : 1));
      await vi.advanceTimersByTimeAsync(NETWORK_DEADLINE_MS);
      expect(await outcome).toMatchObject({
        diagnostic: {
          phase, deadlineMs: NETWORK_DEADLINE_MS,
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
    } finally {
      vi.useRealTimers();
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
        : { bytesRead: oversizedBytes, cause: expect.any(RangeError) }) },
    });
  });

  it('uses the verified LKG when current fetch, body, or a changed Index stalls past one deadline', async () => {
    const chain = await createSignedChain();
    const storage = new MemoryRegistryCacheStorage();
    await createClient(chain, { storage }).load();
    await awaitLkgPersisted(storage);
    // A changed generation signed by the same trusted key forces an Index
    // fetch, which stalls below.
    const changedChain = await createSignedChain(
      { generation: '43' },
      undefined,
      chain.keyPair,
    );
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
      fetch: WorkshopRegistryFetch;
    }>> = [
      {
        label: 'current fetch',
        fetch: async () => await new Promise<Response>(() => undefined),
      },
      {
        label: 'current body',
        fetch: async () => stalledCurrentBody(),
      },
      {
        label: 'changed current then Index fetch',
        fetch: async (input) => input.toString() === currentUrl
          ? bodyResponse(changedChain.descriptorBytes, {
            etag: changedChain.currentEtag,
          })
          : await new Promise<Response>(() => undefined),
      },
    ];

    vi.useFakeTimers();
    try {
      for (const testCase of cases) {
        const fetchRegistry = vi.fn<WorkshopRegistryFetch>(testCase.fetch);
        const acceptancePromise = createClient(chain, {
          fetch: fetchRegistry,
          storage,
        }).load();
        const acceptanceExpectation = expect(
          acceptancePromise,
          testCase.label,
        ).resolves.toMatchObject({ source: 'last-known-good' });
        await vi.waitFor(() => {
          expect(fetchRegistry, testCase.label).toHaveBeenCalled();
        });
        await vi.advanceTimersByTimeAsync(
          NETWORK_DEADLINE_MS,
        );
        await acceptanceExpectation;
        expect(vi.getTimerCount(), testCase.label).toBe(0);
        const signals = fetchRegistry.mock.calls.map(([, init]) => init?.signal);
        expect(signals.every((signal) => signal === signals[0]), testCase.label)
          .toBe(true);
        expect(signals[0]?.aborted, testCase.label).toBe(true);
      }
      await Promise.resolve();
      expect(currentBodyCanceled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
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

  it('fails closed for unknown key, trust domain, schema, expiry, signature, or Index hash', async () => {
    const valid = await createSignedChain();
    const expired = await createSignedChain({
      createdAt: '2026-07-10T00:00:00.000Z',
      expiresAt: '2026-07-17T00:00:00.000Z',
    });
    const currentIndex = registryIndexWireSchemaV4.parse({
      schemaVersion: 4,
      cardManifests: [],
      packages: [],
      openingDirectory: { sha256: 'a'.repeat(64), byteLength: 128 },
    });
    const unknownIndexSchema = await createSignedChain({}, utf8Encoder.encode(
      requireCanonicalJson({ ...currentIndex, schemaVersion: 99 }),
    ));
    const badSignatureBytes = encodeRegistryCanonicalJson(
      registrySnapshotDescriptorWireSchemaV1,
      {
        ...valid.descriptor,
        signature: {
          ...valid.descriptor.signature,
          value: `${valid.descriptor.signature.value[0] === 'A' ? 'B' : 'A'}${valid.descriptor.signature.value.slice(1)}`,
        },
      },
    ).bytes;
    const unknownSchemaBytes = utf8Encoder.encode(JSON.stringify({
      ...valid.descriptor,
      schemaVersion: 2,
    }));

    const cases: Array<Readonly<{
      label: string;
      chain: typeof valid;
      root?: WorkshopRegistryBuildTrustRoot;
      descriptorBytes?: Uint8Array;
      indexBytes?: Uint8Array;
      reason: WorkshopRegistrySnapshotUnavailableError['reason'];
    }>> = [
      {
        label: 'unknown key',
        chain: valid,
        reason: 'DESCRIPTOR_KEY_UNTRUSTED',
        root: trustRoot(valid, {
          keys: [{ keyId: 'another-preview-key', rawPublicKey: valid.rawPublicKey }],
        }),
      },
      {
        label: 'trust domain',
        chain: valid,
        reason: 'DESCRIPTOR_TRUST_MISMATCH',
        root: trustRoot(valid, { trustDomain: 'production' }),
      },
      {
        label: 'schema',
        chain: valid,
        descriptorBytes: unknownSchemaBytes,
        reason: 'DESCRIPTOR_RESPONSE_INVALID',
      },
      {
        label: 'Index schema',
        chain: unknownIndexSchema,
        reason: 'INDEX_INTEGRITY_INVALID',
      },
      { label: 'expiry', chain: expired, reason: 'DESCRIPTOR_EXPIRED' },
      {
        label: 'signature',
        chain: valid,
        descriptorBytes: badSignatureBytes,
        reason: 'DESCRIPTOR_SIGNATURE_INVALID',
      },
      {
        label: 'Index hash',
        chain: valid,
        reason: 'INDEX_INTEGRITY_INVALID',
        indexBytes: utf8Encoder.encode(
          new TextDecoder().decode(valid.indexBytes).replace(
            '"schemaVersion":1',
            '"schemaVersion":2',
          ),
        ),
      },
    ];

    for (const testCase of cases) {
      const descriptorBytes = testCase.descriptorBytes ?? testCase.chain.descriptorBytes;
      const descriptorSha256 = await sha256(descriptorBytes);
      const fetchRegistry = vi.fn<WorkshopRegistryFetch>(async (input) => {
        if (input.toString() === currentUrl) {
          return bodyResponse(descriptorBytes, { etag: `"${descriptorSha256}"` });
        }
        return bodyResponse(testCase.indexBytes ?? testCase.chain.indexBytes);
      });
      await expect(createClient(testCase.chain, {
        fetch: fetchRegistry,
        storage: null,
        root: testCase.root,
      }).load(), testCase.label).rejects.toMatchObject({
        reason: testCase.reason,
      });
    }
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
    expect(root.keys).toHaveLength(1);
    expect(root.keys[0]!.rawPublicKey).toEqual(chain.rawPublicKey);
    expect(root.keys[0]!.rawPublicKey).not.toBe(chain.rawPublicKey);
    expect(() => decodeWorkshopRegistryBuildTrustRootConstants({
      publicKeyRegistryJson: JSON.stringify({
        schemaVersion: 2,
        data: JSON.parse(publicKeyRegistryJson).data,
      }),
      contentBaseUrl,
    })).toThrow('Workshop Registry build trust root is invalid');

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
