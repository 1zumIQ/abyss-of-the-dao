import {
  createSingleVersionEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import type { RegistrySnapshotDescriptor, RegistryTrustDomain } from '@daoyuan/domain/registry/snapshot';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  registrySha256Schema,
  registryTrustDomainSchema,
} from '@daoyuan/domain/registry/authority';

import { readRegistryResponseBytesWithinLimit } from './bounded-response';

const WorkshopRegistryLkgPointerSchemaVersion = 1 as const;

const workshopRegistryLkgPointerDataSchemaV1 = z.object({
  trustDomain: registryTrustDomainSchema,
  descriptorSha256: registrySha256Schema,
  indexSha256: registrySha256Schema,
});

export const workshopRegistryLkgPointerCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopRegistryLkgPointerSchemaVersion,
  dataSchema: workshopRegistryLkgPointerDataSchemaV1,
});

export type WorkshopRegistryLkgPointer = Readonly<
  z.infer<typeof workshopRegistryLkgPointerDataSchemaV1>
>;

export type WorkshopRegistryCache = Readonly<{
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
  delete(request: Request): Promise<boolean>;
  keys(): Promise<readonly Request[]>;
}>;

export type WorkshopRegistryCacheStorage = Readonly<{
  open(cacheName: string): Promise<WorkshopRegistryCache>;
  runExclusive?<Output>(
    lockName: string,
    task: () => Promise<Output>,
  ): Promise<Output>;
}>;

export type WorkshopRegistryLkgStoredBytes = Readonly<{
  pointer: WorkshopRegistryLkgPointer;
  descriptorBytes: Uint8Array;
  indexBytes: Uint8Array;
}>;

type WorkshopRegistryLkgWrite = WorkshopRegistryLkgStoredBytes & Readonly<{
  /** The current signed descriptor verified the cached Index in this load. */
  reuseVerifiedIndex: boolean;
}>;

/**
 * Why the last-known-good copy was not read or written. `cache-busy` and
 * `cache-unavailable` are the browser's own refusals, such as a lock another
 * tab holds, a full quota or a private window; the others are faults.
 */
export class WorkshopRegistryCacheError extends Error {
  readonly _tag = 'WorkshopRegistryCacheError' as const;

  constructor(
    readonly reason: 'cache-busy' | 'cache-unavailable' | 'cache-corrupt' | 'cache-unverified' | 'cache-write-failed',
    options?: ErrorOptions,
  ) {
    super('Workshop Registry cache could not be used', options);
    this.name = 'WorkshopRegistryCacheError';
  }

  /** The browser refused its storage; nothing is wrong with what it holds. */
  get refusedByBrowser(): boolean {
    return this.reason === 'cache-busy' || this.reason === 'cache-unavailable';
  }
}

export function asWorkshopRegistryCacheError(
  error: unknown,
  fault: WorkshopRegistryCacheError['reason'],
): WorkshopRegistryCacheError {
  if (error instanceof WorkshopRegistryCacheError) return error;
  // Cache Storage and Web Locks refuse with a DOMException.
  return new WorkshopRegistryCacheError(
    error instanceof DOMException ? 'cache-unavailable' : fault,
    { cause: error },
  );
}

const CACHE_KEY_ORIGIN = 'https://workshop-registry-cache.invalid';
const POINTER_MAX_BYTES = 4 * 1_024;
const utf8Encoder = new TextEncoder();

function cacheName(trustDomain: RegistryTrustDomain): string {
  return `daoyuan-workshop-registry-lkg-v1-${trustDomain}`;
}

function cacheKey(
  trustDomain: RegistryTrustDomain,
  resource: 'pointer' | 'descriptor' | 'index',
  sha256?: string,
): Request {
  const suffix = resource === 'pointer'
    ? 'current.json'
    : `${resource === 'descriptor' ? 'descriptors' : 'indexes'}/${sha256}.json`;
  return new Request(
    `${CACHE_KEY_ORIGIN}/v1/${trustDomain}/${suffix}`,
    { method: 'GET' },
  );
}

function immutableJsonResponse(bytes: Uint8Array): Response {
  return new Response(Uint8Array.from(bytes).buffer, {
    headers: {
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

async function clearDedicatedCache(cache: WorkshopRegistryCache): Promise<void> {
  const keys = await cache.keys();
  await Promise.all(keys.map((key) => cache.delete(key)));
}

async function keepOnlyCurrentObjects(
  cache: WorkshopRegistryCache,
  trustDomain: RegistryTrustDomain,
  pointer: WorkshopRegistryLkgPointer,
  previousKeys?: readonly Request[],
): Promise<void> {
  const allowedUrls = new Set([
    cacheKey(trustDomain, 'pointer').url,
    cacheKey(trustDomain, 'descriptor', pointer.descriptorSha256).url,
    cacheKey(trustDomain, 'index', pointer.indexSha256).url,
  ]);
  const keys = previousKeys ?? await cache.keys();
  await Promise.all(keys.flatMap((key) => (
    allowedUrls.has(key.url) ? [] : [cache.delete(key)]
  )));
}

export function getBrowserWorkshopRegistryCacheStorage(): WorkshopRegistryCacheStorage | null {
  try {
    if (
      typeof globalThis.caches === 'undefined'
      || typeof globalThis.navigator === 'undefined'
      || !globalThis.navigator.locks
    ) {
      return null;
    }
    const cacheStorage = globalThis.caches;
    const lockManager = globalThis.navigator.locks;
    return Object.freeze({
      open: (name: string) => cacheStorage.open(name),
      runExclusive: async <Output>(
        name: string,
        task: () => Promise<Output>,
      ): Promise<Output> => lockManager.request(
        name,
        { mode: 'exclusive', ifAvailable: true },
        async (lock) => {
          if (!lock) throw new WorkshopRegistryCacheError('cache-busy');
          return await task();
        },
      ),
    });
  } catch {
    // Some browsers throw instead of leaving the API out; both mean no cache.
    return null;
  }
}

function withDedicatedCacheLock<Output>(
  storage: WorkshopRegistryCacheStorage,
  trustDomain: RegistryTrustDomain,
  task: () => Promise<Output>,
): Promise<Output> {
  return storage.runExclusive
    ? storage.runExclusive(
      `daoyuan-workshop-registry-lkg-v1-${trustDomain}`,
      task,
    )
    : task();
}

/**
 * Reads only the dedicated public Registry cache. The caller must fully verify
 * both byte chains again before treating the result as last-known-good. Null
 * means nothing was cached; a copy that cannot be read is cleared and fails.
 */
export async function readWorkshopRegistryLkgBytes(
  storage: WorkshopRegistryCacheStorage,
  trustDomain: RegistryTrustDomain,
  signal: AbortSignal,
  current?: Pick<RegistrySnapshotDescriptor, 'indexSha256' | 'indexByteLength'>,
): Promise<WorkshopRegistryLkgStoredBytes | 'other-index' | null> {
  return withDedicatedCacheLock(storage, trustDomain, async () => {
    const cache = await storage.open(cacheName(trustDomain));
    const pointerResponse = await cache.match(cacheKey(trustDomain, 'pointer'));
    if (!pointerResponse) {
      // Recover objects left by a first-write crash before the pointer switch.
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- recovery is best effort: without a pointer the cache reads as empty either way
      await clearDedicatedCache(cache).catch(() => undefined);
      return null;
    }

    try {
      const pointerBytes = await readRegistryResponseBytesWithinLimit(
        pointerResponse,
        POINTER_MAX_BYTES,
        signal,
      );
      const pointerJson = new TextDecoder('utf-8', { fatal: true }).decode(pointerBytes);
      const decoded = workshopRegistryLkgPointerCodec.safeDecodeJson(pointerJson);
      if (!decoded.success || decoded.data.data.trustDomain !== trustDomain) {
        throw new TypeError('Registry cache pointer is invalid');
      }
      const pointer = decoded.data.data;
      // A different Index is useful only for recovery. Leave its bytes under
      // the pointer and take the same lock again if recovery needs them.
      if (current && pointer.indexSha256 !== current.indexSha256) return 'other-index';
      const [descriptorResponse, indexResponse] = await Promise.all([
        cache.match(cacheKey(trustDomain, 'descriptor', pointer.descriptorSha256)),
        cache.match(cacheKey(trustDomain, 'index', pointer.indexSha256)),
      ]);
      if (!descriptorResponse || !indexResponse) {
        throw new TypeError('Registry cache is incomplete');
      }

      const [descriptorBytes, indexBytes] = await Promise.all([
        readRegistryResponseBytesWithinLimit(
          descriptorResponse,
          REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
          signal,
        ),
        readRegistryResponseBytesWithinLimit(
          indexResponse,
          REGISTRY_INDEX_MAX_CANONICAL_BYTES,
          signal,
          current?.indexByteLength,
        ),
      ]);
      await keepOnlyCurrentObjects(cache, trustDomain, pointer);
      return Object.freeze({ pointer, descriptorBytes, indexBytes });
    } catch (error) {
      if (signal.aborted) throw error;
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- an unreadable cache is not served whether or not clearing it succeeds; the read's own failure is thrown below
      await clearDedicatedCache(cache).catch(() => undefined);
      throw asWorkshopRegistryCacheError(error, 'cache-corrupt');
    }
  });
}

/**
 * Cache Storage has no multi-key transaction. Write immutable bytes first,
 * switch the small versioned pointer last, then sweep objects from the old
 * generation. A crash before the pointer write leaves the previous LKG usable.
 */
export async function writeWorkshopRegistryLkgBytes(
  storage: WorkshopRegistryCacheStorage,
  trustDomain: RegistryTrustDomain,
  write: WorkshopRegistryLkgWrite,
): Promise<void> {
  const pointer = workshopRegistryLkgPointerCodec.encode(write.pointer).data;
  if (pointer.trustDomain !== trustDomain) {
    throw new TypeError('Registry cache trust domain is invalid');
  }
  await withDedicatedCacheLock(storage, trustDomain, async () => {
    const cache = await storage.open(cacheName(trustDomain));
    await cache.put(
      cacheKey(trustDomain, 'descriptor', pointer.descriptorSha256),
      immutableJsonResponse(write.descriptorBytes),
    );
    // Another tab may have swept the verified Index between the read and write locks.
    const index = cacheKey(trustDomain, 'index', pointer.indexSha256);
    const keys = write.reuseVerifiedIndex ? await cache.keys() : undefined;
    if (!keys?.some((key) => key.url === index.url)) {
      await cache.put(index, immutableJsonResponse(write.indexBytes));
    }

    const pointerJson = workshopRegistryLkgPointerCodec.encodeJson(pointer);
    await cache.put(
      cacheKey(trustDomain, 'pointer'),
      new Response(utf8Encoder.encode(pointerJson).buffer, {
        headers: {
          'Cache-Control': 'no-store',
          'Content-Type': 'application/json; charset=utf-8',
        },
      }),
    );
    await keepOnlyCurrentObjects(cache, trustDomain, pointer, keys);
  });
}
