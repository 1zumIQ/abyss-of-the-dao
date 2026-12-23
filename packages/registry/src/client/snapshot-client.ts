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

type VerifiedCachedSnapshot = Readonly<{
  snapshot: VerifiedSnapshotBytes;
  pointer: WorkshopRegistryLkgPointer;
}>;

export const NETWORK_DEADLINE_MS = 30_000;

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
  const stableDescriptorBytes = Uint8Array.from(descriptorBytes);
  const stableIndexBytes = Uint8Array.from(indexBytes);

  return Object.freeze({
    identity,
    descriptor,
    index,
    expiresAtEpochMilliseconds,
    copyDescriptorBytes: () => Uint8Array.from(stableDescriptorBytes),
    copyIndexBytes: () => Uint8Array.from(stableIndexBytes),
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
    descriptorBytes,
    descriptorSha256: verified.identity.sha256,
  });
}

/** Checks Index bytes against a descriptor `verifyDescriptorBytes` accepted. */
async function verifyIndexForDescriptor(
  verified: Awaited<ReturnType<typeof verifyDescriptorBytes>>,
  indexBytes: Uint8Array,
): Promise<VerifiedSnapshotBytes> {
  const { descriptor, descriptorBytes, descriptorSha256 } = verified;
  let index: VerifiedRegistryIndex;
  try {
    index = await verifyRegistryIndexBytesAgainstDescriptorV1(descriptor, indexBytes);
  } catch (error) {
    throw asWorkshopRegistrySnapshotUnavailableError(error, 'INDEX_INTEGRITY_INVALID');
  }
  return Object.freeze({
    handle: createSnapshotHandle(descriptor, index.current, descriptorBytes, indexBytes),
    index,
    descriptorBytes: Uint8Array.from(descriptorBytes),
    descriptorSha256,
    indexBytes: Uint8Array.from(indexBytes),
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

async function tryReadVerifiedLkg(
  storage: WorkshopRegistryCacheStorage | null,
  observedAt: number,
  trustRoot: StableWorkshopRegistryBuildTrustRoot,
  signal: AbortSignal,
  onCacheFailure: (failure: WorkshopRegistryCacheError) => void,
): Promise<VerifiedCachedSnapshot | null> {
  if (signal.aborted) {
    throw new WorkshopRegistrySnapshotUnavailableError('SNAPSHOT_ABORTED');
  }
  if (!storage) return null;
  try {
    const stored = await readWorkshopRegistryLkgBytes(
      storage,
      trustRoot.trustDomain,
    );
    if (signal.aborted) {
      throw new WorkshopRegistrySnapshotUnavailableError('SNAPSHOT_ABORTED');
    }
    if (!stored) return null;
    const snapshot = await verifyCompleteSnapshotBytes(
      stored.descriptorBytes,
      stored.indexBytes,
      observedAt,
      trustRoot,
    );
    if (signal.aborted) {
      throw new WorkshopRegistrySnapshotUnavailableError('SNAPSHOT_ABORTED');
    }
    if (
      stored.pointer.descriptorSha256 !== snapshot.descriptorSha256
      || stored.pointer.indexSha256 !== snapshot.handle.identity.indexSha256
    ) {
      throw new TypeError('Registry cache pointer names other content');
    }
    return Object.freeze({ snapshot, pointer: stored.pointer });
  } catch (error) {
    if (signal.aborted) {
      throw new WorkshopRegistrySnapshotUnavailableError('SNAPSHOT_ABORTED', { cause: error });
    }
    // A copy whose signed validity ended is ordinary; the network answers instead.
    if (!(error instanceof RegistrySnapshotFreshnessError)) {
      onCacheFailure(asWorkshopRegistryCacheError(error, 'cache-unverified'));
    }
    return null;
  }
}

async function fetchCurrentSnapshot(
  currentUrl: string,
  fetchRegistry: WorkshopRegistryFetch,
  cached: VerifiedCachedSnapshot | null,
  observedAt: number,
  trustRoot: StableWorkshopRegistryBuildTrustRoot,
  lifetimeSignal: AbortSignal,
  timers: TimerPort,
): Promise<Readonly<{
  snapshot: VerifiedSnapshotBytes;
  /** The current descriptor is byte-identical to the verified LKG pointer. */
  reusedFromLkg: boolean;
}>> {
  const abortController = new AbortController();
  // One deadline covers both fetches and both bodies.
  const deadline = timers.setTimeout(() => abortController.abort(), NETWORK_DEADLINE_MS);
  const abortForLifetime = () => abortController.abort(lifetimeSignal.reason);
  if (lifetimeSignal.aborted) abortForLifetime();
  else {
    lifetimeSignal.addEventListener('abort', abortForLifetime, { once: true });
  }
  const signal = abortController.signal;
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
      // The signed bytes are content-addressed, so the LKG comparison below
      // reuses the verified snapshot without any HTTP validator.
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
    // The current descriptor is byte-identical to the verified LKG pointer, so
    // its paired Index is still the authentic current Index: reuse the already
    // verified snapshot instead of fetching it again.
    if (
      cached
      && cached.pointer.descriptorSha256 === verifiedDescriptor.descriptorSha256
    ) {
      return Object.freeze({ snapshot: cached.snapshot, reusedFromLkg: true });
    }
    const indexUrl = resolveAuthenticatedIndexUrl(
      verifiedDescriptor.descriptor,
      trustRoot,
    );
    diagnostic.expectedIndexBytes = verifiedDescriptor.descriptor.indexByteLength;
    stage = 'index-fetch';
    delete diagnostic.httpStatus;
    let indexResponse: Response;
    try {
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
    const snapshot = await verifyIndexForDescriptor(verifiedDescriptor, indexBytes);
    return Object.freeze({ snapshot, reusedFromLkg: false });
  } catch (error) {
    const failure = classifySnapshotFailure(error);
    failure.stage = stage;
    failure.diagnostic = {
      ...diagnostic,
      ...(signal.aborted && !lifetimeSignal.aborted
        ? { deadlineMs: NETWORK_DEADLINE_MS } : {}),
    };
    throw failure;
  } finally {
    timers.clearTimeout(deadline);
    lifetimeSignal.removeEventListener('abort', abortForLifetime);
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
    const cached = await tryReadVerifiedLkg(
      storage,
      observedAt,
      trustRoot,
      lifetimeSignal,
      onCacheFailure,
    );
    try {
      const current = await fetchCurrentSnapshot(
        currentUrl,
        fetchRegistry,
        cached,
        observedAt,
        trustRoot,
        lifetimeSignal,
        timers,
      );
      if (lifetimeSignal.aborted) {
        throw new WorkshopRegistrySnapshotUnavailableError('SNAPSHOT_ABORTED');
      }
      current.snapshot.handle.assertFreshAt(requireObservedAt(now));
      if (!current.reusedFromLkg) {
        void persistVerifiedSnapshotBestEffort(storage, current.snapshot, onCacheFailure);
      }
      return Object.freeze({ handle: current.snapshot.handle, source: 'current' });
    } catch (error) {
      if (lifetimeSignal.aborted) {
        throw new WorkshopRegistrySnapshotUnavailableError('SNAPSHOT_ABORTED', { cause: error });
      }
      const refreshFailure = classifySnapshotFailure(error);
      if (cached?.snapshot.handle.isFreshAt(requireObservedAt(now))) {
        return Object.freeze({
          handle: cached.snapshot.handle,
          source: 'last-known-good',
          refreshFailure,
        });
      }
      throw refreshFailure;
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
