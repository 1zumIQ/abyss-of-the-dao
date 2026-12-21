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
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import * as Effect from 'effect/Effect';

import type { EffectRunner } from '@daoyuan/effect-kit/run';
import { runServerEffect, withFailurePhase } from '@daoyuan/monitoring/effect';

import { createColdReadLeases } from './cold-read-lease';

/** A provider or verification Promise as a step; its failure stays as raised. */
function hostStep<A>(step: () => Promise<A>): Effect.Effect<A, unknown> {
  return Effect.tryPromise({ try: step, catch: (cause) => cause });
}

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

/** The exact release of one verified snapshot whose ReleaseDocument a request reads. */
export type MaterializedReleaseDocumentEvidenceKey = Readonly<{
  packageId: string;
  version: string;
  /** The Index's canonical byte length of the document, counted against the cache budget. */
  byteLength: number;
}>;

/**
 * Verified ReleaseDocuments kept with the snapshot whose Index verified them.
 * `reuse` returns a settled document verified under the identical cached
 * snapshot, or runs `verify` with the caller's own I/O. Only a success is
 * kept, and only while that snapshot stays cached; its eviction releases them.
 */
export type MaterializedReleaseDocumentEvidence = Readonly<{
  reuse<E>(
    snapshot: MaterializedRegistrySnapshot,
    release: MaterializedReleaseDocumentEvidenceKey,
    verify: Effect.Effect<ReleaseDocument, E>,
  ): Effect.Effect<ReleaseDocument, E>;
}>;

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

/** Declares the one failure a {@link MaterializedRegistryReader} rejects with, for a `portStep` that calls it. */
export function declareSnapshotReadFailure(raised: unknown): MaterializedRegistryReadError | undefined {
  return raised instanceof MaterializedRegistryReadError ? raised : undefined;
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

type VerifiedReleaseDocumentCacheEntry = Readonly<{
  descriptorIdentity: string;
  canonicalByteLength: number;
  document: ReleaseDocument;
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
): MaterializedRegistryReader & {
  readCurrent(): Promise<AuthenticatedRegistryCurrent>;
  releaseDocuments: MaterializedReleaseDocumentEvidence;
} {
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
  // Isolate scope holds only settled values: verified generations, the
  // ReleaseDocuments verified under them, and the leases of either being read
  // cold. In-flight reads stay with the request that started them, so a
  // canceled request cannot strand another. Both share one byte budget.
  const verifiedSnapshots = new Map<string, VerifiedSnapshotCacheEntry>();
  const verifiedReleaseDocuments = new Map<string, VerifiedReleaseDocumentCacheEntry>();
  const coldReads = createColdReadLeases();
  const runner = options.runner;
  let cachedCanonicalByteLength = 0;

  const evictOldestReleaseDocument = (): boolean => {
    const oldest = verifiedReleaseDocuments.entries().next().value as
      | readonly [string, VerifiedReleaseDocumentCacheEntry]
      | undefined;
    if (!oldest) return false;
    verifiedReleaseDocuments.delete(oldest[0]);
    cachedCanonicalByteLength -= oldest[1].canonicalByteLength;
    return true;
  };

  const evictOldestSnapshot = (): boolean => {
    const oldest = verifiedSnapshots.entries().next().value as
      | readonly [string, VerifiedSnapshotCacheEntry]
      | undefined;
    if (!oldest) return false;
    verifiedSnapshots.delete(oldest[0]);
    cachedCanonicalByteLength -= oldest[1].canonicalByteLength;
    for (const [key, release] of verifiedReleaseDocuments) {
      if (release.descriptorIdentity !== oldest[0]) continue;
      verifiedReleaseDocuments.delete(key);
      cachedCanonicalByteLength -= release.canonicalByteLength;
    }
    return true;
  };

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
    while (verifiedSnapshots.size > cacheLimits.maxEntries && evictOldestSnapshot());
    // ReleaseDocuments give way before any generation does.
    while (
      cachedCanonicalByteLength > cacheLimits.maxCanonicalBytes
      && (evictOldestReleaseDocument() || evictOldestSnapshot())
    );
  };

  const cachedSnapshotIdentity = (snapshot: MaterializedRegistrySnapshot): string | null => {
    for (const [identity, entry] of verifiedSnapshots) {
      if (entry.snapshot === snapshot) return identity;
    }
    return null;
  };

  const readCachedReleaseDocument = (key: string): ReleaseDocument | undefined => {
    const cached = verifiedReleaseDocuments.get(key);
    if (!cached) return undefined;
    verifiedReleaseDocuments.delete(key);
    verifiedReleaseDocuments.set(key, cached);
    return cached.document;
  };

  /** Whether a document of `byteLength` fits the budget beside every cached generation. */
  const fitsBesideSnapshots = (byteLength: number): boolean => {
    if (cacheLimits === null) return false;
    let snapshotByteLength = 0;
    for (const entry of verifiedSnapshots.values()) snapshotByteLength += entry.canonicalByteLength;
    return snapshotByteLength + byteLength <= cacheLimits.maxCanonicalBytes;
  };

  /** Keeps a document only while its exact generation is still cached and within the budget. */
  const cacheVerifiedReleaseDocument = (
    snapshot: MaterializedRegistrySnapshot,
    key: string,
    release: MaterializedReleaseDocumentEvidenceKey,
    document: ReleaseDocument,
  ): void => {
    const descriptorIdentity = cachedSnapshotIdentity(snapshot);
    if (
      cacheLimits === null
      || descriptorIdentity === null
      || verifiedReleaseDocuments.has(key)
    ) return;
    if (!fitsBesideSnapshots(release.byteLength)) return;
    verifiedReleaseDocuments.set(key, Object.freeze({
      descriptorIdentity,
      canonicalByteLength: release.byteLength,
      document,
    }));
    cachedCanonicalByteLength += release.byteLength;
    while (
      cachedCanonicalByteLength > cacheLimits.maxCanonicalBytes
      && evictOldestReleaseDocument()
    );
  };

  const releaseDocuments: MaterializedReleaseDocumentEvidence = Object.freeze({
    reuse<E>(
      snapshot: MaterializedRegistrySnapshot,
      release: MaterializedReleaseDocumentEvidenceKey,
      verify: Effect.Effect<ReleaseDocument, E>,
    ): Effect.Effect<ReleaseDocument, E> {
      return Effect.suspend(() => {
        const descriptorIdentity = cachedSnapshotIdentity(snapshot);
        // Without a cached generation, or room beside it, nothing can be kept,
        // so concurrent reads proceed on their own instead of waiting on a lease.
        if (descriptorIdentity === null || !fitsBesideSnapshots(release.byteLength)) return verify;
        const key = `${descriptorIdentity}\u0000${release.packageId}\u0000${release.version}`;
        return coldReads.read(
          key,
          () => readCachedReleaseDocument(key),
          verify.pipe(Effect.tap((document) => Effect.sync(() => {
            cacheVerifiedReleaseDocument(snapshot, key, release, document);
          }))),
        );
      });
    },
  });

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
  ): Effect.Effect<MaterializedRegistrySnapshot, unknown> {
    const verify = verifySnapshot(descriptorIdentity, descriptorBytes, descriptor, indexUrl);
    if (cacheLimits === null) return verify;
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
  const verifySnapshot = Effect.fn('registry.materialized.verify-snapshot')(function* (
    descriptorIdentity: string,
    descriptorBytes: Uint8Array,
    descriptor: RegistrySnapshotDescriptorWireV1,
    indexUrl: string,
  ): Effect.fn.Return<MaterializedRegistrySnapshot, unknown> {
    const indexBytes = yield* hostStep(
      () => fetchImmutableBytes(indexUrl, Object.freeze({ cache: 'force-cache' })),
    ).pipe(withFailurePhase('registry_index_read'));
    return yield* Effect.gen(function* () {
      const authenticated = yield* hostStep(() => authenticateRegistryIndexBytesAgainstDescriptorV1(
        descriptor,
        indexBytes,
      ));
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
    }).pipe(Effect.catchDefect(Effect.fail), withFailurePhase('registry_index_verify'));
  });

  type CurrentRead = Readonly<{
    current: AuthenticatedRegistryCurrent;
    load: Effect.Effect<MaterializedRegistrySnapshot, unknown>;
  }>;

  const runOptions = runner === undefined ? {} : { runner };

  function currentRead(
    indexSha256: string,
    hasVerifiedIndex: boolean,
    load: Effect.Effect<MaterializedRegistrySnapshot, unknown>,
  ): CurrentRead {
    return { current: { indexSha256, hasVerifiedIndex, loadSnapshot: () => runServerEffect(load, runOptions) }, load };
  }

  const readCurrentEffect = Effect.fn('registry.materialized.read-current')(function* (): Effect.fn.Return<
    CurrentRead,
    unknown
  > {
    const descriptorBytes = yield* hostStep(readCurrentPointer).pipe(withFailurePhase('registry_current_read'));
    // Only exact bytes already verified in this instance can skip descriptor verification.
    if (descriptorBytes instanceof Uint8Array && descriptorBytes.byteLength <= REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES) {
      const stableCurrentBytes = Uint8Array.from(descriptorBytes);
      for (const [identity, entry] of verifiedSnapshots) {
        if (stableCurrentBytes.byteLength !== entry.descriptorBytes.byteLength
          || !entry.descriptorBytes.every((byte, index) => byte === stableCurrentBytes[index])) continue;
        const descriptor = entry.snapshot.descriptor;
        yield* Effect.try({
          try: () => { assertDescriptorHasStarted(descriptor); },
          catch: (cause) => cause,
        }).pipe(
          withFailurePhase('registry_descriptor_verify'),
          Effect.mapError((error) => readError(error, descriptor)),
        );
        const snapshot = readCachedSnapshot(identity)!;
        return currentRead(snapshot.descriptor.indexSha256, true, Effect.succeed(snapshot));
      }
    }
    const verifiedDescriptor = yield* hostStep(
      () => decodeRegistrySnapshotDescriptorCanonicalBytesV1(descriptorBytes),
    ).pipe(withFailurePhase('registry_descriptor_verify'));
    const descriptor = verifiedDescriptor.wire;
    const descriptorIdentity = verifiedDescriptor.identity.canonicalJson;
    const indexUrl = yield* Effect.gen(function* () {
      const url = resolveAuthenticatedIndexUrl(descriptor, trustRoot);
      const rawPublicKey = trustRoot.keys.get(descriptor.signature.keyId);
      if (!rawPublicKey) return yield* Effect.fail(new RegistrySnapshotSignatureVerificationError());
      yield* hostStep(() => verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(descriptor, {
        trustDomain: trustRoot.trustDomain,
        keyId: descriptor.signature.keyId,
        rawPublicKey,
      }));
      assertDescriptorHasStarted(descriptor);
      return url;
    }).pipe(
      Effect.catchDefect(Effect.fail),
      withFailurePhase('registry_descriptor_verify'),
      Effect.mapError((error) => readError(error, descriptor)),
    );

    // A cache miss still verifies the exact Index authenticated by this pointer read.
    return currentRead(
      descriptor.indexSha256,
      verifiedSnapshots.has(descriptorIdentity),
      loadVerifiedSnapshot(
        descriptorIdentity,
        verifiedDescriptor.identity.bytes,
        descriptor,
        indexUrl,
      ).pipe(Effect.catchDefect(Effect.fail), Effect.mapError((error) => readError(error, descriptor))),
    );
  }, Effect.catchDefect(Effect.fail), Effect.mapError((error) => (
    error instanceof MaterializedRegistryReadError ? error : readError(error)
  )));

  function readCurrent(): Promise<AuthenticatedRegistryCurrent> {
    return runServerEffect(readCurrentEffect().pipe(Effect.map(({ current }) => current)), runOptions);
  }

  const loadCurrentSnapshot = () => runServerEffect(readCurrentEffect().pipe(Effect.flatMap(({ load }) => load)), runOptions);
  return Object.assign(loadCurrentSnapshot, { readCurrent, releaseDocuments });
}
