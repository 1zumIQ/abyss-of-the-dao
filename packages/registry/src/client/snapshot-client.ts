import { deepFreeze } from '@daoyuan/schema/deep-freeze';
import { systemTimers, type TimerPort } from '@daoyuan/effect-kit/timer-port';
import { readFailureIdHeader } from '@daoyuan/monitoring/failure-reference';

import {
  type RegistryTrustDomain,
  assertRegistrySnapshotDescriptorFreshAtV1,
  migrateRegistrySnapshotDescriptorWireToCurrent,
  RegistrySnapshotFreshnessError,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
  type RegistrySnapshotDescriptor,
  type VerifiedRegistryIndex,
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  verifyRegistryIndexBytesAgainstDescriptorV1,
} from '@daoyuan/domain/registry/snapshot';
import type { RegistryIndex } from '@daoyuan/domain/registry/snapshot';
import {
  REGISTRY_DISCOVERY_PATH_V1,
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  registryContentUrl,
} from '@daoyuan/domain/registry/authority';

import {
  asWorkshopRegistryCacheError,
  getBrowserWorkshopRegistryCacheStorage,
  readWorkshopRegistryLkgBytes,
  writeWorkshopRegistryLkgBytes,
  type WorkshopRegistryCacheError,
  type WorkshopRegistryCacheStorage,
  type WorkshopRegistryLkgPointer,
  type WorkshopRegistryLkgStoredBytes,
} from './lkg-cache';
import {
  getWorkshopRegistryBuildTrustRoot,
  type StableWorkshopRegistryBuildTrustRoot,
} from './trust-root';
import {
  cancelResponseBodyBestEffort,
  readRegistryResponseBytesWithinLimit,
  RegistryResponseReadError,
  settleRegistryOperationBeforeAbort,
} from './bounded-response';
import {
  asWorkshopRegistrySnapshotUnavailableError,
  WorkshopRegistrySnapshotUnavailableError,
  type WorkshopRegistrySnapshotFailureReason,
  type WorkshopRegistrySnapshotStage,
} from '@daoyuan/domain/registry/consumer-failure';

type WorkshopRegistrySnapshotIdentity = Readonly<{
  trustDomain: RegistryTrustDomain;
  generation: string;
  indexSha256: string;
}>;

export type WorkshopRegistrySnapshotHandle = Readonly<{
  identity: WorkshopRegistrySnapshotIdentity;
  descriptor: RegistrySnapshotDescriptor;
  index: RegistryIndex;
  expiresAtEpochMilliseconds: number;
  copyDescriptorBytes: () => Uint8Array;
  copyIndexBytes: () => Uint8Array;
  isFreshAt: (observedAtEpochMilliseconds: number) => boolean;
  assertFreshAt: (observedAtEpochMilliseconds: number) => void;
}>;

export type WorkshopRegistrySnapshotAcceptance = Readonly<{
  handle: WorkshopRegistrySnapshotHandle;
}> & (
  | Readonly<{ source: 'current' }>
  /** The verified cached copy, served because checking the current one failed. */
  | Readonly<{
    source: 'last-known-good';
    refreshFailure: WorkshopRegistrySnapshotUnavailableError;
  }>
);

export type WorkshopRegistrySnapshotClient = Readonly<{
  /** One-shot per tab session. A second call returns the same fixed handle. */
  load: () => Promise<WorkshopRegistrySnapshotAcceptance>;
  dispose?: () => void;
}>;

export type WorkshopRegistryFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export type WorkshopRegistrySnapshotClientOptions = Readonly<{
  currentUrl: string;
  fetch?: WorkshopRegistryFetch;
  cacheStorage?: WorkshopRegistryCacheStorage | null;
  /** Receives a cached copy that could not be read, verified or written. It never changes what `load` answers. */
  onCacheFailure?: (failure: WorkshopRegistryCacheError) => void;
  now?: () => number;
  /**
   * Runs the network deadline. This client stays Effect-free because the
   * preview Worker loads its byte acceptor; tests pass virtual timers.
   */
  timers?: TimerPort;
}>;

export type WorkshopRegistrySnapshotBytesAcceptanceInput = Readonly<{
  descriptorBytes: Uint8Array;
  indexBytes: Uint8Array;
  observedAtEpochMilliseconds: number;
}>;

type VerifiedSnapshotBytes = Readonly<{
  handle: WorkshopRegistrySnapshotHandle;
  index: VerifiedRegistryIndex;
  descriptorBytes: Uint8Array;
  descriptorSha256: string;
  indexBytes: Uint8Array;
}>;

export const NETWORK_DEADLINE_MS = 30_000;
/** How long a failed load may still wait for the cached copy. */
const RECOVERY_GRACE_MS = 10_000;

function validateCurrentUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch (error) {
    throw new TypeError('Workshop Registry current URL is invalid', { cause: error });
  }
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:')
    || url.username !== ''
    || url.password !== ''
    || url.pathname !== REGISTRY_DISCOVERY_PATH_V1
    || url.search !== ''
    || url.hash !== ''
  ) {
    throw new TypeError('Workshop Registry current URL is invalid');
  }
  return url.toString();
}

function requireObservedAt(now: () => number): number {
  const observedAt = now();
  if (!Number.isSafeInteger(observedAt)) {
    throw new TypeError('Workshop Registry observed time must be a safe integer');
  }
  return observedAt;
}

function classifySnapshotFailure(
  error: unknown,
  fallback: WorkshopRegistrySnapshotFailureReason = 'UNKNOWN',
): WorkshopRegistrySnapshotUnavailableError {
  if (error instanceof RegistrySnapshotFreshnessError) {
    return new WorkshopRegistrySnapshotUnavailableError(
      error.code === 'REGISTRY_SNAPSHOT_EXPIRED'
        ? 'DESCRIPTOR_EXPIRED'
        : 'DESCRIPTOR_NOT_YET_VALID',
      { cause: error },
    );
  }
  return asWorkshopRegistrySnapshotUnavailableError(error, fallback);
}

function createSnapshotHandle(
  descriptor: RegistrySnapshotDescriptor,
  index: RegistryIndex,
  descriptorBytes: Uint8Array,
  indexBytes: Uint8Array,
): WorkshopRegistrySnapshotHandle {
  const identity = Object.freeze({
    trustDomain: descriptor.trustDomain,
    generation: descriptor.generation,
    indexSha256: descriptor.indexSha256,
  });
  const expiresAtEpochMilliseconds = Date.parse(descriptor.expiresAt);

  return Object.freeze({
    identity,
    descriptor,
    index,
    expiresAtEpochMilliseconds,
    copyDescriptorBytes: () => Uint8Array.from(descriptorBytes),
    copyIndexBytes: () => Uint8Array.from(indexBytes),
    isFreshAt(observedAtEpochMilliseconds: number): boolean {
      try {
        assertRegistrySnapshotDescriptorFreshAtV1(
          descriptor,
          observedAtEpochMilliseconds,
        );
        return true;
      } catch (error) {
        if (error instanceof RegistrySnapshotFreshnessError) return false;
        throw error;
      }
    },
    assertFreshAt(observedAtEpochMilliseconds: number): void {
      assertRegistrySnapshotDescriptorFreshAtV1(
        descriptor,
        observedAtEpochMilliseconds,
      );
    },
  });
}

async function verifyDescriptorBytes(
  descriptorBytes: Uint8Array,
  observedAt: number,
  trustRoot: StableWorkshopRegistryBuildTrustRoot,
) {
  let verified;
  try {
    verified = await decodeRegistrySnapshotDescriptorCanonicalBytesV1(
      descriptorBytes,
    );
  } catch (error) {
    throw asWorkshopRegistrySnapshotUnavailableError(error, 'DESCRIPTOR_RESPONSE_INVALID');
  }
  const wire = verified.wire;
  if (
    wire.trustDomain !== trustRoot.trustDomain
    || wire.contentBaseUrl !== trustRoot.contentBaseUrl
  ) {
    throw new WorkshopRegistrySnapshotUnavailableError(
      'DESCRIPTOR_TRUST_MISMATCH',
    );
  }
  const rawPublicKey = trustRoot.findRawPublicKey(wire.signature.keyId);
  if (!rawPublicKey) {
    throw new WorkshopRegistrySnapshotUnavailableError(
      'DESCRIPTOR_KEY_UNTRUSTED',
    );
  }

  try {
    await verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(wire, {
      trustDomain: trustRoot.trustDomain,
      keyId: wire.signature.keyId,
      rawPublicKey,
    });
  } catch (error) {
    throw asWorkshopRegistrySnapshotUnavailableError(error, 'DESCRIPTOR_SIGNATURE_INVALID');
  }
  assertRegistrySnapshotDescriptorFreshAtV1(wire, observedAt);
  const descriptor = deepFreeze(
    migrateRegistrySnapshotDescriptorWireToCurrent(wire),
  );
  return Object.freeze({
    descriptor,
    descriptorBytes: verified.identity.bytes,
    descriptorSha256: verified.identity.sha256,
  });
}

type VerifiedDescriptor = Awaited<ReturnType<typeof verifyDescriptorBytes>>;

/** Checks Index bytes against a descriptor `verifyDescriptorBytes` accepted. */
async function verifyIndexForDescriptor(
  verified: VerifiedDescriptor,
  indexBytes: Uint8Array,
): Promise<VerifiedSnapshotBytes> {
  const { descriptor, descriptorBytes, descriptorSha256 } = verified;
  let index: VerifiedRegistryIndex;
  try {
    index = await verifyRegistryIndexBytesAgainstDescriptorV1(descriptor, indexBytes);
  } catch (error) {
    throw asWorkshopRegistrySnapshotUnavailableError(error, 'INDEX_INTEGRITY_INVALID');
  }
  // One private copy of the authenticated bytes, shared by the handle and the cache write.
  const authenticatedIndexBytes = index.identity.bytes;
  return Object.freeze({
    handle: createSnapshotHandle(descriptor, index.current, descriptorBytes, authenticatedIndexBytes),
    index,
    descriptorBytes,
    descriptorSha256,
    indexBytes: authenticatedIndexBytes,
  });
}

async function verifyCompleteSnapshotBytes(
  descriptorBytes: Uint8Array,
  indexBytes: Uint8Array,
  observedAt: number,
  trustRoot: StableWorkshopRegistryBuildTrustRoot,
): Promise<VerifiedSnapshotBytes> {
  if (
    !(descriptorBytes instanceof Uint8Array)
    || descriptorBytes.byteLength > REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES
  ) {
    throw new WorkshopRegistrySnapshotUnavailableError(
      'DESCRIPTOR_RESPONSE_INVALID',
    );
  }
  if (
    !(indexBytes instanceof Uint8Array)
    || indexBytes.byteLength > REGISTRY_INDEX_MAX_CANONICAL_BYTES
  ) {
    throw new WorkshopRegistrySnapshotUnavailableError(
      'INDEX_RESPONSE_INVALID',
    );
  }
  return verifyIndexForDescriptor(
    await verifyDescriptorBytes(descriptorBytes, observedAt, trustRoot),
    indexBytes,
  );
}

function resolveAuthenticatedIndexUrl(
  descriptor: RegistrySnapshotDescriptor,
  trustRoot: StableWorkshopRegistryBuildTrustRoot,
): string {
  const resolved = registryContentUrl(descriptor.contentBaseUrl, descriptor.indexPath);
  if (resolved === null || descriptor.contentBaseUrl !== trustRoot.contentBaseUrl) {
    throw new WorkshopRegistrySnapshotUnavailableError(
      'DESCRIPTOR_TRUST_MISMATCH',
    );
  }
  return resolved;
}

/**
 * Reads the cached copy without verifying it. It answers null when nothing can
 * be used, once `signal` aborts at the latest, and never rejects.
 */
async function readStoredLkg(
  storage: WorkshopRegistryCacheStorage | null,
  trustRoot: StableWorkshopRegistryBuildTrustRoot,
  signal: AbortSignal,
  onCacheFailure: (error: unknown) => void,
  /** Receives the read itself, which holds the cache lock until it settles. */
  onRead: (read: Promise<unknown>) => void,
  current?: RegistrySnapshotDescriptor,
): ReturnType<typeof readWorkshopRegistryLkgBytes> {
  if (!storage) return null;
  try {
    const read = readWorkshopRegistryLkgBytes(storage, trustRoot.trustDomain, signal, current);
    onRead(read);
    return await settleRegistryOperationBeforeAbort(read, signal);
  } catch (error) {
    onCacheFailure(error);
    return null;
  }
}

/** Accepts the cached copy on its own full signed chain, for when the current one could not be checked. */
async function verifyStoredLkg(
  stored: WorkshopRegistryLkgStoredBytes,
  observedAt: number,
  trustRoot: StableWorkshopRegistryBuildTrustRoot,
  onCacheFailure: (error: unknown) => void,
): Promise<VerifiedSnapshotBytes | null> {
  try {
    const snapshot = await verifyCompleteSnapshotBytes(
      stored.descriptorBytes,
      stored.indexBytes,
      observedAt,
      trustRoot,
    );
    if (
      stored.pointer.descriptorSha256 !== snapshot.descriptorSha256
      || stored.pointer.indexSha256 !== snapshot.handle.identity.indexSha256
    ) {
      throw new TypeError('Registry cache pointer names other content');
    }
    return snapshot;
  } catch (error) {
    // A copy whose signed validity ended is ordinary.
    if (!(error instanceof RegistrySnapshotFreshnessError)) onCacheFailure(error);
    return null;
  }
}

async function fetchCurrentSnapshot(
  currentUrl: string,
  fetchRegistry: WorkshopRegistryFetch,
  /** Checks the cached Index against the current descriptor; null when it is another one or unusable. */
  verifyStoredIndex: (descriptor: VerifiedDescriptor) => Promise<VerifiedSnapshotBytes | null>,
  observedAt: number,
  trustRoot: StableWorkshopRegistryBuildTrustRoot,
  lifetimeSignal: AbortSignal,
  /** Aborts with the lifetime or at the deadline. */
  signal: AbortSignal,
): Promise<VerifiedSnapshotBytes> {
  let stage: WorkshopRegistrySnapshotStage = 'descriptor-fetch';
  const diagnostic: NonNullable<WorkshopRegistrySnapshotUnavailableError['diagnostic']> = {};
  /** A body that stopped, or that the deadline stopped, says nothing about the content it would have had. */
  const bodyFailure = (
    error: unknown,
    interrupted: WorkshopRegistrySnapshotFailureReason,
    invalid: WorkshopRegistrySnapshotFailureReason,
  ): WorkshopRegistrySnapshotUnavailableError => {
    if (lifetimeSignal.aborted) return classifySnapshotFailure(error, 'SNAPSHOT_ABORTED');
    const read = error instanceof RegistryResponseReadError ? error : undefined;
    if (read?.bytesRead !== undefined) diagnostic.bytesRead = read.bytesRead;
    if (read?.declaredBytes !== undefined) diagnostic.declaredBytes = read.declaredBytes;
    return classifySnapshotFailure(
      error,
      signal.aborted || read?.reason === 'response-interrupted' ? interrupted : invalid,
    );
  };
  try {
    let response: Response;
    try {
      // Never send a caller conditional header: a 304 would need the browser
      // HTTP cache to materialize its body, which engines handle differently.
      // The signed bytes are content-addressed, so the cached Index below is
      // reused without any HTTP validator.
      response = await settleRegistryOperationBeforeAbort(
        fetchRegistry(currentUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-cache',
          credentials: 'same-origin',
          redirect: 'error',
          signal,
        }),
        signal,
      );
    } catch (error) {
      throw classifySnapshotFailure(
        error,
        lifetimeSignal.aborted
          ? 'SNAPSHOT_ABORTED'
          : 'DESCRIPTOR_SOURCE_UNAVAILABLE',
      );
    }
    diagnostic.httpStatus = response.status;
    if (response.status !== 200) {
      const failure = new WorkshopRegistrySnapshotUnavailableError(
        'DESCRIPTOR_SOURCE_UNAVAILABLE',
        { failureId: readFailureIdHeader(response.headers) },
      );
      cancelResponseBodyBestEffort(response, failure);
      throw failure;
    }

    let descriptorBytes: Uint8Array;
    stage = 'descriptor-read';
    try {
      descriptorBytes = await readRegistryResponseBytesWithinLimit(
        response,
        REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
        signal,
      );
    } catch (error) {
      throw bodyFailure(error, 'DESCRIPTOR_TRANSFER_INTERRUPTED', 'DESCRIPTOR_RESPONSE_INVALID');
    }
    diagnostic.descriptorBytes = descriptorBytes.byteLength;
    stage = 'descriptor-verify';
    const verifiedDescriptor = await verifyDescriptorBytes(
      descriptorBytes,
      observedAt,
      trustRoot,
    );
    const storedSnapshot = await verifyStoredIndex(verifiedDescriptor);
    if (storedSnapshot) return storedSnapshot;
    const indexUrl = resolveAuthenticatedIndexUrl(
      verifiedDescriptor.descriptor,
      trustRoot,
    );
    diagnostic.expectedIndexBytes = verifiedDescriptor.descriptor.indexByteLength;
    stage = 'index-fetch';
    delete diagnostic.httpStatus;
    let indexResponse: Response;
    try {
      signal.throwIfAborted();
      indexResponse = await settleRegistryOperationBeforeAbort(
        fetchRegistry(indexUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'force-cache',
          credentials: 'omit',
          redirect: 'error',
          signal,
        }),
        signal,
      );
    } catch (error) {
      throw classifySnapshotFailure(
        error,
        lifetimeSignal.aborted
          ? 'SNAPSHOT_ABORTED'
          : 'INDEX_SOURCE_UNAVAILABLE',
      );
    }
    diagnostic.httpStatus = indexResponse.status;
    if (indexResponse.status !== 200) {
      const failure = new WorkshopRegistrySnapshotUnavailableError(
        'INDEX_SOURCE_UNAVAILABLE',
      );
      cancelResponseBodyBestEffort(indexResponse, failure);
      throw failure;
    }
    let indexBytes: Uint8Array;
    stage = 'index-read';
    try {
      indexBytes = await readRegistryResponseBytesWithinLimit(
        indexResponse,
        REGISTRY_INDEX_MAX_CANONICAL_BYTES,
        signal,
        verifiedDescriptor.descriptor.indexByteLength,
      );
    } catch (error) {
      throw bodyFailure(error, 'INDEX_TRANSFER_INTERRUPTED', 'INDEX_RESPONSE_INVALID');
    }
    diagnostic.indexBytes = indexBytes.byteLength;
    stage = 'index-verify';
    return await verifyIndexForDescriptor(verifiedDescriptor, indexBytes);
  } catch (error) {
    const failure = classifySnapshotFailure(error);
    failure.stage = stage;
    failure.diagnostic = {
      ...diagnostic,
      ...(signal.aborted && !lifetimeSignal.aborted
        ? { deadlineMs: NETWORK_DEADLINE_MS } : {}),
    };
    throw failure;
  }
}

function pointerForAcceptedSnapshot(
  snapshot: VerifiedSnapshotBytes,
): WorkshopRegistryLkgPointer {
  return Object.freeze({
    trustDomain: snapshot.handle.identity.trustDomain,
    descriptorSha256: snapshot.descriptorSha256,
    indexSha256: snapshot.handle.identity.indexSha256,
  });
}

async function persistVerifiedSnapshotBestEffort(
  storage: WorkshopRegistryCacheStorage | null,
  snapshot: VerifiedSnapshotBytes,
  reuseVerifiedIndex: boolean,
  onCacheFailure: (failure: WorkshopRegistryCacheError) => void,
): Promise<void> {
  try {
    if (!storage) return;
    const pointer = pointerForAcceptedSnapshot(snapshot);
    await writeWorkshopRegistryLkgBytes(
      storage,
      snapshot.handle.identity.trustDomain,
      {
        pointer,
        descriptorBytes: snapshot.descriptorBytes,
        indexBytes: snapshot.indexBytes,
        reuseVerifiedIndex,
      },
    );
  } catch (error) {
    // The accepted in-memory snapshot stands without its cached copy.
    onCacheFailure(asWorkshopRegistryCacheError(error, 'cache-write-failed'));
  }
}

function resolveFetch(fetchOption: WorkshopRegistryFetch | undefined): WorkshopRegistryFetch {
  if (fetchOption) return fetchOption;
  if (typeof globalThis.fetch !== 'function') {
    throw new TypeError('Workshop Registry fetch is unavailable');
  }
  return globalThis.fetch.bind(globalThis);
}

/**
 * Re-accepts transferred public bytes against this exact browser/Worker build.
 * No caller-selected trust root is accepted, so postMessage and runtime key
 * registries cannot expand the build allowlist.
 */
export async function acceptWorkshopRegistrySnapshotBytesValue(
  input: WorkshopRegistrySnapshotBytesAcceptanceInput,
): Promise<Readonly<{
  descriptor: RegistrySnapshotDescriptor;
  handle: WorkshopRegistrySnapshotHandle;
  index: VerifiedRegistryIndex;
}>> {
  try {
    const { handle, index } = await verifyCompleteSnapshotBytes(
      input.descriptorBytes,
      input.indexBytes,
      input.observedAtEpochMilliseconds,
      getWorkshopRegistryBuildTrustRoot(),
    );
    return Object.freeze({ descriptor: handle.descriptor, handle, index });
  } catch (error) {
    if (error instanceof RegistrySnapshotFreshnessError) throw error;
    throw classifySnapshotFailure(error);
  }
}

export function createWorkshopRegistrySnapshotClient(
  options: WorkshopRegistrySnapshotClientOptions,
): WorkshopRegistrySnapshotClient {
  const currentUrl = validateCurrentUrl(options.currentUrl);
  let trustRoot: StableWorkshopRegistryBuildTrustRoot;
  try {
    trustRoot = getWorkshopRegistryBuildTrustRoot();
  } catch (error) {
    throw asWorkshopRegistrySnapshotUnavailableError(error, 'BUILD_TRUST_INVALID');
  }
  const fetchRegistry = resolveFetch(options.fetch);
  const now = options.now ?? Date.now;
  const timers = options.timers ?? systemTimers;
  const storage = options.cacheStorage === undefined
    ? getBrowserWorkshopRegistryCacheStorage()
    : options.cacheStorage;
  const onCacheFailure = options.onCacheFailure ?? (() => undefined);
  const lifetimeController = new AbortController();
  const lifetimeSignal = lifetimeController.signal;

  let fixedAcceptance: Promise<WorkshopRegistrySnapshotAcceptance> | null = null;
  const loadOnce = async (): Promise<WorkshopRegistrySnapshotAcceptance> => {
    if (lifetimeSignal.aborted) {
      throw new WorkshopRegistrySnapshotUnavailableError('SNAPSHOT_ABORTED');
    }
    const observedAt = requireObservedAt(now);
    const loadController = new AbortController();
    const { signal } = loadController;
    // The cached copy outlives the network deadline: timers overdue after a
    // suspended page would otherwise abort the copy a failed load recovers with.
    const cacheController = new AbortController();
    const cacheSignal = cacheController.signal;
    let endRecoveryGrace: (() => void) | undefined;
    // One deadline covers both fetches and both bodies.
    const deadline = timers.setTimeout(() => loadController.abort(), NETWORK_DEADLINE_MS);
    const abortForLifetime = () => {
      loadController.abort(lifetimeSignal.reason);
      cacheController.abort(lifetimeSignal.reason);
    };
    lifetimeSignal.addEventListener('abort', abortForLifetime, { once: true });
    const reportCacheFailure = (error: unknown) => {
      if (!cacheSignal.aborted) onCacheFailure(asWorkshopRegistryCacheError(error, 'cache-unverified'));
    };
    // The network attempt stops waiting for a stalled cache at its own deadline.
    const deadlinePassed = new Promise<null>((resolve) => {
      signal.addEventListener('abort', () => resolve(null), { once: true });
    });
    let stored: ReturnType<typeof readStoredLkg> | undefined;
    let verifiedStoredDescriptor: string | undefined;
    const cacheReads: Promise<unknown>[] = [];
    const readCache = (current?: RegistrySnapshotDescriptor) => readStoredLkg(
      storage, trustRoot, cacheSignal, reportCacheFailure, (read) => { cacheReads.push(read); }, current,
    );
    const fallback = async () => {
      const pending = stored ??= readCache();
      if (await pending === 'other-index' && stored === pending) stored = readCache();
      const copy = await stored;
      return copy === 'other-index' ? null : copy;
    };
    // A slow or stalled current request still needs a recovery copy ready
    // before the one network deadline. A fast generation change reads only
    // the small old pointer, leaving the old Index in Cache Storage.
    const recovery = timers.setTimeout(() => { void fallback(); }, NETWORK_DEADLINE_MS / 2);
    const verifyStoredIndex = async (descriptor: VerifiedDescriptor) => {
      const reading = stored ??= readCache(descriptor.descriptor);
      const copy = await Promise.race([reading, deadlinePassed]);
      if (copy === 'other-index') return null;
      if (copy?.pointer.indexSha256 !== descriptor.descriptor.indexSha256) return null;
      try {
        const verified = await verifyIndexForDescriptor(descriptor, copy.indexBytes);
        verifiedStoredDescriptor = copy.pointer.descriptorSha256;
        return verified;
      } catch (error) {
        reportCacheFailure(error);
        // Neither serve this copy nor keep it: the fetched Index replaces it.
        stored = Promise.resolve(null);
        return null;
      }
    };
    try {
      const current = await fetchCurrentSnapshot(
        currentUrl,
        fetchRegistry,
        verifyStoredIndex,
        observedAt,
        trustRoot,
        lifetimeSignal,
        signal,
      );
      if (lifetimeSignal.aborted) {
        throw new WorkshopRegistrySnapshotUnavailableError('SNAPSHOT_ABORTED');
      }
      current.handle.assertFreshAt(requireObservedAt(now));
      // A speculative fallback must not block acceptance of the current Index.
      // It still holds the cache lock, so the write follows once it lets go.
      cacheController.abort();
      if (verifiedStoredDescriptor !== current.descriptorSha256) {
        void Promise.allSettled(cacheReads).then(() => (
          persistVerifiedSnapshotBestEffort(storage, current, verifiedStoredDescriptor !== undefined, onCacheFailure)
        ));
      }
      return Object.freeze({ handle: current.handle, source: 'current' });
    } catch (error) {
      if (!lifetimeSignal.aborted) {
        const grace = timers.setTimeout(() => cacheController.abort(), RECOVERY_GRACE_MS);
        endRecoveryGrace = () => timers.clearTimeout(grace);
      }
      const copy = lifetimeSignal.aborted ? null : await fallback();
      const lastKnownGood = copy && await verifyStoredLkg(copy, observedAt, trustRoot, reportCacheFailure);
      if (lifetimeSignal.aborted) {
        throw new WorkshopRegistrySnapshotUnavailableError('SNAPSHOT_ABORTED', { cause: error });
      }
      const refreshFailure = classifySnapshotFailure(error);
      if (lastKnownGood?.handle.isFreshAt(requireObservedAt(now))) {
        return Object.freeze({
          handle: lastKnownGood.handle,
          source: 'last-known-good',
          refreshFailure,
        });
      }
      throw refreshFailure;
    } finally {
      timers.clearTimeout(recovery);
      endRecoveryGrace?.();
      cacheController.abort();
      loadController.abort();
      timers.clearTimeout(deadline);
      lifetimeSignal.removeEventListener('abort', abortForLifetime);
    }
  };

  return Object.freeze({
    load(): Promise<WorkshopRegistrySnapshotAcceptance> {
      if (fixedAcceptance) return fixedAcceptance;

      const pendingAcceptance = loadOnce();
      fixedAcceptance = pendingAcceptance;
      void pendingAcceptance.catch(() => {
        if (fixedAcceptance === pendingAcceptance) {
          fixedAcceptance = null;
        }
      });
      return fixedAcceptance;
    },
    dispose(): void {
      lifetimeController.abort();
    },
  });
}
