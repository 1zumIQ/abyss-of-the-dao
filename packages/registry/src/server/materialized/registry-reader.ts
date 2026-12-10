import 'server-only';

import {
  type RegistryTrustDomain,
  RegistrySnapshotFreshnessError,
  RegistrySnapshotSignatureVerificationError,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  authenticateRegistryIndexBytesAgainstDescriptorV1,
} from '@daoyuan/domain/registry/snapshot';
import {
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  registryContentBaseUrlSchema,
  registrySignatureSchemaV1,
  registryTrustDomainSchema,
  type RegistrySnapshotDescriptorWireV1,
} from '@daoyuan/domain/registry/authority';
import type {
  RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { runFailurePhase, runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';

import type { EffectRunner } from '@daoyuan/effect-kit/run';

import { createColdReadLeases } from './cold-read-lease';

type MaterializedRegistryFetchOptions = Readonly<{
  cache: 'no-store' | 'force-cache';
}>;

export type MaterializedRegistryByteFetcher = (
  url: string,
  options: MaterializedRegistryFetchOptions,
) => Promise<Uint8Array>;

export type MaterializedRegistryCurrentPointerReader = () => Promise<Uint8Array>;

type MaterializedRegistryTrustKey = Readonly<{
  keyId: string;
  rawPublicKey: Uint8Array;
}>;

/**
 * Build-owned trust metadata. A descriptor can select a key that is already in
 * this allowlist, but content read from the Registry can never add a trust root.
 */
export type MaterializedRegistryBuiltInTrustRoot = Readonly<{
  trustDomain: RegistryTrustDomain;
  contentBaseUrl: string;
  keys: readonly MaterializedRegistryTrustKey[];
}>;

export type MaterializedRegistrySnapshot = Readonly<{
  descriptor: RegistrySnapshotDescriptorWireV1;
  index: RegistryIndex;
}>;

export type MaterializedRegistryReader = () => Promise<MaterializedRegistrySnapshot>;

export type AuthenticatedRegistryCurrent = Readonly<{
  indexSha256: string;
  hasVerifiedIndex: boolean;
  loadSnapshot: MaterializedRegistryReader;
}>;

export class MaterializedRegistryReadError extends Error {
  readonly code = 'MATERIALIZED_REGISTRY_READ_FAILED' as const;

  constructor(options?: ErrorOptions, readonly diagnostics?: Readonly<{
    trustDomain: RegistryTrustDomain;
    contentBaseUrl: string;
    verifiedCacheEnabled: boolean;
    verifiedCacheEntries: number;
    verifiedCacheBytes: number;
    generation?: string;
    indexSha256?: string;
    expiresAt?: string;
  }>) {
    super('Materialized Registry is unavailable', options);
    this.name = 'MaterializedRegistryReadError';
  }
}

export type MaterializedRegistryReaderOptions = Readonly<{
  readCurrentPointer: MaterializedRegistryCurrentPointerReader;
  fetchImmutableBytes: MaterializedRegistryByteFetcher;
  /** Must be imported from the Workshop build's domain-specific key allowlist. */
  builtInTrustRoot: MaterializedRegistryBuiltInTrustRoot;
  verifiedSnapshotCache?: false | Readonly<{
    maxEntries: number;
    maxCanonicalBytes: number;
  }>;
  /** Runs the cold-read leases and object deadlines; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>;

type StableTrustRoot = Readonly<{
  trustDomain: RegistryTrustDomain;
  contentBaseUrl: string;
  keys: ReadonlyMap<string, Uint8Array>;
}>;

const DEFAULT_VERIFIED_SNAPSHOT_CACHE_MAX_ENTRIES = 2;
const DEFAULT_VERIFIED_SNAPSHOT_CACHE_MAX_CANONICAL_BYTES = 32 * 1024 * 1024;

type VerifiedSnapshotCacheEntry = Readonly<{
  canonicalByteLength: number;
  descriptorBytes: Uint8Array;
  snapshot: MaterializedRegistrySnapshot;
}>;

function resolveVerifiedSnapshotCacheLimits(
  input: MaterializedRegistryReaderOptions['verifiedSnapshotCache'],
): Readonly<{
  maxEntries: number;
  maxCanonicalBytes: number;
}> | null {
  if (input === false) return null;
  const limits = input ?? {
    maxEntries: DEFAULT_VERIFIED_SNAPSHOT_CACHE_MAX_ENTRIES,
    maxCanonicalBytes: DEFAULT_VERIFIED_SNAPSHOT_CACHE_MAX_CANONICAL_BYTES,
  };
  if (
    !Number.isSafeInteger(limits.maxEntries)
    || limits.maxEntries <= 0
    || !Number.isSafeInteger(limits.maxCanonicalBytes)
    || limits.maxCanonicalBytes <= 0
  ) {
    throw new TypeError('Materialized Registry verified snapshot cache is invalid');
  }
  return Object.freeze({
    maxEntries: limits.maxEntries,
    maxCanonicalBytes: limits.maxCanonicalBytes,
  });
}

function snapshotTrustRoot(input: MaterializedRegistryBuiltInTrustRoot): StableTrustRoot {
  const trustDomain = registryTrustDomainSchema.parse(input.trustDomain);
  const contentBaseUrl = registryContentBaseUrlSchema.parse(input.contentBaseUrl);
  const keys = new Map<string, Uint8Array>();

  for (const key of input.keys) {
    const keyId = registrySignatureSchemaV1.shape.keyId.safeParse(key.keyId);
    if (
      !keyId.success
      || keys.has(keyId.data)
      || !(key.rawPublicKey instanceof Uint8Array)
      || key.rawPublicKey.byteLength !== 32
    ) {
      throw new TypeError('Materialized Registry trust root is invalid');
    }
    keys.set(keyId.data, Uint8Array.from(key.rawPublicKey));
  }
  if (keys.size === 0) {
    throw new TypeError('Materialized Registry trust root is invalid');
  }

  return Object.freeze({ trustDomain, contentBaseUrl, keys });
}

function resolveAuthenticatedIndexUrl(
  descriptor: RegistrySnapshotDescriptorWireV1,
  trustRoot: StableTrustRoot,
): string {
  if (
    descriptor.trustDomain !== trustRoot.trustDomain
    || descriptor.contentBaseUrl !== trustRoot.contentBaseUrl
  ) {
    throw new RegistrySnapshotSignatureVerificationError();
  }

  const resolved = new URL(descriptor.indexPath, descriptor.contentBaseUrl).toString();
  if (resolved !== `${trustRoot.contentBaseUrl}${descriptor.indexPath}`) {
    throw new RegistrySnapshotSignatureVerificationError();
  }
  return resolved;
}

function assertDescriptorHasStarted(descriptor: RegistrySnapshotDescriptorWireV1): void {
  if (Date.now() < Date.parse(descriptor.createdAt)) {
    throw new RegistrySnapshotFreshnessError('REGISTRY_SNAPSHOT_NOT_YET_VALID');
  }
}

/**
 * Reads one complete signed generation. The mutable descriptor is deliberately
 * fetched exactly once per call; every later locator comes from those verified
 * bytes, so a concurrent current-pointer change cannot mix generations.
 *
 * SSR intentionally relaxes only the descriptor expiry bound. An expired but
 * correctly signed generation remains safe for read-only search indexing; a
 * not-yet-started generation is still rejected, while the browser consumer
 * session owns the complete interactive freshness gate.
 */
export function createMaterializedRegistryReader(
  options: MaterializedRegistryReaderOptions,
): MaterializedRegistryReader & { readCurrent(): Promise<AuthenticatedRegistryCurrent> } {
  if (typeof options.readCurrentPointer !== 'function') {
    throw new TypeError('Materialized Registry current pointer reader is invalid');
  }
  if (typeof options.fetchImmutableBytes !== 'function') {
    throw new TypeError('Materialized Registry immutable byte fetcher is invalid');
  }
  const readCurrentPointer = options.readCurrentPointer;
  const fetchImmutableBytes = options.fetchImmutableBytes;
  const trustRoot = snapshotTrustRoot(options.builtInTrustRoot);
  const cacheLimits = resolveVerifiedSnapshotCacheLimits(
    options.verifiedSnapshotCache,
  );
  // Isolate scope holds only settled values: verified generations, and the
  // leases of generations being read cold. In-flight reads stay with the
  // request that started them, so a canceled request cannot strand another.
  const verifiedSnapshots = new Map<string, VerifiedSnapshotCacheEntry>();
  const coldReads = createColdReadLeases({ runner: options.runner });
  let cachedCanonicalByteLength = 0;

  const readCachedSnapshot = (
    descriptorIdentity: string,
  ): MaterializedRegistrySnapshot | null => {
    const cached = verifiedSnapshots.get(descriptorIdentity);
    if (!cached) return null;
    verifiedSnapshots.delete(descriptorIdentity);
    verifiedSnapshots.set(descriptorIdentity, cached);
    return cached.snapshot;
  };

  const cacheVerifiedSnapshot = (
    descriptorIdentity: string,
    entry: VerifiedSnapshotCacheEntry,
  ): void => {
    if (
      cacheLimits === null
      || entry.canonicalByteLength > cacheLimits.maxCanonicalBytes
    ) return;
    verifiedSnapshots.set(descriptorIdentity, entry);
    cachedCanonicalByteLength += entry.canonicalByteLength;
    while (
      verifiedSnapshots.size > cacheLimits.maxEntries
      || cachedCanonicalByteLength > cacheLimits.maxCanonicalBytes
    ) {
      const oldest = verifiedSnapshots.entries().next().value as
        | readonly [string, VerifiedSnapshotCacheEntry]
        | undefined;
      if (!oldest) break;
      verifiedSnapshots.delete(oldest[0]);
      cachedCanonicalByteLength -= oldest[1].canonicalByteLength;
    }
  };

  function readError(error: unknown, descriptor?: RegistrySnapshotDescriptorWireV1) {
    return new MaterializedRegistryReadError({ cause: error }, {
      trustDomain: trustRoot.trustDomain,
      contentBaseUrl: trustRoot.contentBaseUrl,
      verifiedCacheEnabled: cacheLimits !== null,
      verifiedCacheEntries: verifiedSnapshots.size,
      verifiedCacheBytes: cachedCanonicalByteLength,
      ...(descriptor === undefined ? {} : {
        generation: descriptor.generation,
        indexSha256: descriptor.indexSha256,
        expiresAt: descriptor.expiresAt,
      }),
    });
  }

  /**
   * Concurrent cold reads of one generation share a lease, so only one fetches
   * the Index at a time. Without a cache there is no settled snapshot to wait for.
   */
  function loadVerifiedSnapshot(
    descriptorIdentity: string,
    descriptorBytes: Uint8Array,
    descriptor: RegistrySnapshotDescriptorWireV1,
    indexUrl: string,
  ): Promise<MaterializedRegistrySnapshot> {
    const verify = () => verifySnapshot(descriptorIdentity, descriptorBytes, descriptor, indexUrl);
    if (cacheLimits === null) return verify();
    return coldReads.read(
      descriptorIdentity,
      () => readCachedSnapshot(descriptorIdentity) ?? undefined,
      verify,
    );
  }

  /**
   * Reads and verifies one generation's Index with this request's own I/O.
   * The SHA-256 digest is the last await: the settled cache is checked after
   * it, and the synchronous decode caches its snapshot in the same run. A read
   * that overlaps another after a lease expired therefore still decodes the
   * generation at most once per isolate and shares one snapshot object.
   */
  async function verifySnapshot(
    descriptorIdentity: string,
    descriptorBytes: Uint8Array,
    descriptor: RegistrySnapshotDescriptorWireV1,
    indexUrl: string,
  ): Promise<MaterializedRegistrySnapshot> {
    const indexBytes = await runFailurePhase(
      'registry_index_read',
      () => fetchImmutableBytes(indexUrl, Object.freeze({ cache: 'force-cache' })),
    );
    return runFailurePhase('registry_index_verify', async () => {
      const authenticated = await authenticateRegistryIndexBytesAgainstDescriptorV1(
        descriptor,
        indexBytes,
      );
      const settled = readCachedSnapshot(descriptorIdentity);
      if (settled) return settled;
      const verifiedIndex = authenticated.decode();
      const snapshot = Object.freeze({ descriptor, index: verifiedIndex.current });
      cacheVerifiedSnapshot(descriptorIdentity, Object.freeze({
        canonicalByteLength: verifiedIndex.identity.byteLength,
        descriptorBytes,
        snapshot,
      }));
      return snapshot;
    });
  }

  async function readCurrent(): Promise<AuthenticatedRegistryCurrent> {
    let observedDescriptor: RegistrySnapshotDescriptorWireV1 | undefined;
    try {
      const descriptorBytes = await runFailurePhase('registry_current_read', readCurrentPointer);
      // Only exact bytes already verified in this instance can skip descriptor verification.
      if (descriptorBytes instanceof Uint8Array && descriptorBytes.byteLength <= REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES) {
        const stableCurrentBytes = Uint8Array.from(descriptorBytes);
        for (const [identity, entry] of verifiedSnapshots) {
          if (stableCurrentBytes.byteLength !== entry.descriptorBytes.byteLength
            || !entry.descriptorBytes.every((byte, index) => byte === stableCurrentBytes[index])) continue;
          observedDescriptor = entry.snapshot.descriptor;
          runFailurePhaseSync('registry_descriptor_verify', () => assertDescriptorHasStarted(entry.snapshot.descriptor));
          const snapshot = readCachedSnapshot(identity)!;
          return { indexSha256: snapshot.descriptor.indexSha256, hasVerifiedIndex: true, loadSnapshot: async () => snapshot };
        }
      }
      const verifiedDescriptor = await runFailurePhase(
        'registry_descriptor_verify',
        () => decodeRegistrySnapshotDescriptorCanonicalBytesV1(descriptorBytes),
      );
      const descriptor = verifiedDescriptor.wire;
      observedDescriptor = descriptor;
      const descriptorIdentity = verifiedDescriptor.identity.canonicalJson;
      const indexUrl = await runFailurePhase('registry_descriptor_verify', async () => {
        const url = resolveAuthenticatedIndexUrl(descriptor, trustRoot);
        const rawPublicKey = trustRoot.keys.get(descriptor.signature.keyId);
        if (!rawPublicKey) throw new RegistrySnapshotSignatureVerificationError();
        await verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(descriptor, {
          trustDomain: trustRoot.trustDomain,
          keyId: descriptor.signature.keyId,
          rawPublicKey,
        });
        assertDescriptorHasStarted(descriptor);
        return url;
      });

      // A cache miss still verifies the exact Index authenticated by this pointer read.
      return {
        indexSha256: descriptor.indexSha256,
        hasVerifiedIndex: verifiedSnapshots.has(descriptorIdentity),
        async loadSnapshot() {
          try {
            return await loadVerifiedSnapshot(
              descriptorIdentity,
              verifiedDescriptor.identity.bytes,
              descriptor,
              indexUrl,
            );
          } catch (error) {
            throw readError(error, descriptor);
          }
        },
      };
    } catch (error) {
      throw readError(error, observedDescriptor);
    }
  }

  return Object.assign(async () => (await readCurrent()).loadSnapshot(), { readCurrent });
}
