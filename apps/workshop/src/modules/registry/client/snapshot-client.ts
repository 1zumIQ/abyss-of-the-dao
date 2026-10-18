import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  type RegistryTrustDomain,
} from '@/modules/registry/domain';
import {
  assertRegistrySnapshotDescriptorFreshAtV1,
  migrateRegistrySnapshotDescriptorWireToCurrent,
  RegistrySnapshotFreshnessError,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
  type RegistrySnapshotDescriptor,
  type VerifiedRegistryIndex,
} from '@/modules/registry/domain';
import type { RegistryIndex } from '@/modules/registry/domain';
import {
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  verifyRegistryIndexBytesAgainstDescriptorV1,
} from '@/modules/registry/domain';

import {
  getBrowserWorkshopRegistryCacheStorage,
  readWorkshopRegistryLkgBytes,
  writeWorkshopRegistryLkgBytes,
  type WorkshopRegistryCacheStorage,
  type WorkshopRegistryLkgPointer,
} from './lkg-cache';
import {
  getWorkshopRegistryBuildTrustRoot,
  snapshotWorkshopRegistryBuildTrustRoot,
  type StableWorkshopRegistryBuildTrustRoot,
} from './trust-root';
import {
  readRegistryResponseBytesWithinLimit,
  settleRegistryOperationBeforeAbort,
} from './bounded-response';

export type WorkshopRegistrySnapshotIdentity = Readonly<{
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
  source: 'current' | 'last-known-good';
}>;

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
  now?: () => number;
}>;

export type WorkshopRegistrySnapshotBytesAcceptanceInput = Readonly<{
  descriptorBytes: Uint8Array;
  indexBytes: Uint8Array;
  observedAtEpochMilliseconds: number;
}>;

export class WorkshopRegistrySnapshotUnavailableError extends Error {
  readonly code = 'WORKSHOP_REGISTRY_SNAPSHOT_UNAVAILABLE' as const;

  constructor() {
    super('Workshop Registry content is temporarily unavailable');
    this.name = 'WorkshopRegistrySnapshotUnavailableError';
  }
}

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

const CURRENT_PATHNAME = '/workshop-static/registry/v1/current.json';
export const WORKSHOP_REGISTRY_NETWORK_DEADLINE_MILLISECONDS = 30_000;

function validateCurrentUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError('Workshop Registry current URL is invalid');
  }
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:')
    || url.username !== ''
    || url.password !== ''
    || url.pathname !== CURRENT_PATHNAME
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

function deepFreeze<Output>(value: Output): Output {
  const visited = new WeakSet<object>();
  const freeze = (input: unknown): void => {
    if (typeof input !== 'object' || input === null || visited.has(input)) return;
    visited.add(input);
    for (const child of Object.values(input)) freeze(child);
    Object.freeze(input);
  };
  freeze(value);
  return value;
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
      } catch {
        return false;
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
  const verified = await decodeRegistrySnapshotDescriptorCanonicalBytesV1(
    descriptorBytes,
  );
  const wire = verified.wire;
  if (
    wire.trustDomain !== trustRoot.trustDomain
    || wire.contentBaseUrl !== trustRoot.contentBaseUrl
  ) {
    throw new WorkshopRegistrySnapshotUnavailableError();
  }
  const rawPublicKey = trustRoot.findRawPublicKey(wire.signature.keyId);
  if (!rawPublicKey) throw new WorkshopRegistrySnapshotUnavailableError();

  await verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(wire, {
    trustDomain: trustRoot.trustDomain,
    keyId: wire.signature.keyId,
    rawPublicKey,
  });
  assertRegistrySnapshotDescriptorFreshAtV1(wire, observedAt);
  const descriptor = deepFreeze(
    migrateRegistrySnapshotDescriptorWireToCurrent(wire),
  );
  return Object.freeze({
    descriptor,
    descriptorSha256: verified.identity.sha256,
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
    || !(indexBytes instanceof Uint8Array)
    || indexBytes.byteLength > REGISTRY_INDEX_MAX_CANONICAL_BYTES
  ) {
    throw new WorkshopRegistrySnapshotUnavailableError();
  }
  const verifiedDescriptor = await verifyDescriptorBytes(
    descriptorBytes,
    observedAt,
    trustRoot,
  );
  const verifiedIndex = await verifyRegistryIndexBytesAgainstDescriptorV1(
    verifiedDescriptor.descriptor,
    indexBytes,
  );
  const index = deepFreeze(verifiedIndex.current);
  return Object.freeze({
    handle: createSnapshotHandle(
      verifiedDescriptor.descriptor,
      index,
      descriptorBytes,
      indexBytes,
    ),
    index: verifiedIndex,
    descriptorBytes: Uint8Array.from(descriptorBytes),
    descriptorSha256: verifiedDescriptor.descriptorSha256,
    indexBytes: Uint8Array.from(indexBytes),
  });
}

declare const verifiedSnapshotCapabilityBrand: unique symbol;

/**
 * Opaque proof that transferred bytes passed the build-root signature,
 * freshness, descriptor linkage, and canonical Index checks in this realm.
 */
export type WorkshopRegistryVerifiedSnapshotCapability = object & Readonly<{
  [verifiedSnapshotCapabilityBrand]: never;
}>;

export type WorkshopRegistryVerifiedSnapshotCapabilityValue = Readonly<{
  descriptor: RegistrySnapshotDescriptor;
  handle: WorkshopRegistrySnapshotHandle;
  index: VerifiedRegistryIndex;
}>;

const verifiedSnapshotCapabilities = new WeakMap<
  object,
  WorkshopRegistryVerifiedSnapshotCapabilityValue
>();

function issueVerifiedSnapshotCapability(
  snapshot: VerifiedSnapshotBytes,
): WorkshopRegistryVerifiedSnapshotCapability {
  const capability = Object.freeze({});
  verifiedSnapshotCapabilities.set(capability, Object.freeze({
    descriptor: snapshot.handle.descriptor,
    handle: snapshot.handle,
    index: snapshot.index,
  }));
  return capability as WorkshopRegistryVerifiedSnapshotCapability;
}

/** Performs only an O(1) identity lookup; it never re-parses public bytes. */
export function readWorkshopRegistryVerifiedSnapshotCapability(
  input: unknown,
): WorkshopRegistryVerifiedSnapshotCapabilityValue {
  if (typeof input !== 'object' || input === null) {
    throw new WorkshopRegistrySnapshotUnavailableError();
  }
  const value = verifiedSnapshotCapabilities.get(input);
  if (!value) throw new WorkshopRegistrySnapshotUnavailableError();
  return value;
}

function resolveAuthenticatedIndexUrl(
  descriptor: RegistrySnapshotDescriptor,
  trustRoot: StableWorkshopRegistryBuildTrustRoot,
): string {
  const resolved = new URL(descriptor.indexPath, descriptor.contentBaseUrl).toString();
  const expected = `${trustRoot.contentBaseUrl}${descriptor.indexPath}`;
  if (resolved !== expected) throw new WorkshopRegistrySnapshotUnavailableError();
  return resolved;
}

function requireCurrentEtag(
  response: Response,
  descriptorSha256?: string,
): string {
  const etag = response.headers.get('etag');
  const expected = descriptorSha256 === undefined
    ? null
    : `"${descriptorSha256}"`;
  if (!/^"[0-9a-f]{64}"$/u.test(etag ?? '') || (expected && etag !== expected)) {
    throw new WorkshopRegistrySnapshotUnavailableError();
  }
  return etag!;
}

async function tryReadVerifiedLkg(
  storage: WorkshopRegistryCacheStorage | null,
  observedAt: number,
  trustRoot: StableWorkshopRegistryBuildTrustRoot,
  signal: AbortSignal,
): Promise<VerifiedCachedSnapshot | null> {
  if (signal.aborted) throw new WorkshopRegistrySnapshotUnavailableError();
  if (!storage) return null;
  try {
    const stored = await readWorkshopRegistryLkgBytes(
      storage,
      trustRoot.trustDomain,
    );
    if (signal.aborted) throw new WorkshopRegistrySnapshotUnavailableError();
    if (!stored) return null;
    const snapshot = await verifyCompleteSnapshotBytes(
      stored.descriptorBytes,
      stored.indexBytes,
      observedAt,
      trustRoot,
    );
    if (signal.aborted) throw new WorkshopRegistrySnapshotUnavailableError();
    if (
      stored.pointer.descriptorSha256 !== snapshot.descriptorSha256
      || stored.pointer.indexSha256 !== snapshot.handle.identity.indexSha256
    ) {
      return null;
    }
    return Object.freeze({ snapshot, pointer: stored.pointer });
  } catch {
    if (signal.aborted) throw new WorkshopRegistrySnapshotUnavailableError();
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
): Promise<Readonly<{
  snapshot: VerifiedSnapshotBytes;
  currentEtag: string;
  notModified: boolean;
}>> {
  const abortController = new AbortController();
  const deadline = setTimeout(
    () => abortController.abort(),
    WORKSHOP_REGISTRY_NETWORK_DEADLINE_MILLISECONDS,
  );
  const abortForLifetime = () => abortController.abort(lifetimeSignal.reason);
  if (lifetimeSignal.aborted) abortForLifetime();
  else {
    lifetimeSignal.addEventListener('abort', abortForLifetime, { once: true });
  }
  const signal = abortController.signal;
  try {
    const headers = new Headers({ Accept: 'application/json' });
    if (cached) headers.set('If-None-Match', cached.pointer.currentEtag);
    const response = await settleRegistryOperationBeforeAbort(
      fetchRegistry(currentUrl, {
        method: 'GET',
        headers,
        cache: 'no-cache',
        credentials: 'same-origin',
        redirect: 'error',
        signal,
      }),
      signal,
    );

    if (response.status === 304) {
      if (!cached || requireCurrentEtag(response) !== cached.pointer.currentEtag) {
        throw new WorkshopRegistrySnapshotUnavailableError();
      }
      return Object.freeze({
        snapshot: cached.snapshot,
        currentEtag: cached.pointer.currentEtag,
        notModified: true,
      });
    }
    if (response.status !== 200) {
      throw new WorkshopRegistrySnapshotUnavailableError();
    }

    const descriptorBytes = await readRegistryResponseBytesWithinLimit(
      response,
      REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
      signal,
    );
    const verifiedDescriptor = await verifyDescriptorBytes(
      descriptorBytes,
      observedAt,
      trustRoot,
    );
    const currentEtag = requireCurrentEtag(
      response,
      verifiedDescriptor.descriptorSha256,
    );
    const indexUrl = resolveAuthenticatedIndexUrl(
      verifiedDescriptor.descriptor,
      trustRoot,
    );
    const indexResponse = await settleRegistryOperationBeforeAbort(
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
    if (indexResponse.status !== 200) {
      throw new WorkshopRegistrySnapshotUnavailableError();
    }
    const indexBytes = await readRegistryResponseBytesWithinLimit(
      indexResponse,
      REGISTRY_INDEX_MAX_CANONICAL_BYTES,
      signal,
    );
    const snapshot = await verifyCompleteSnapshotBytes(
      descriptorBytes,
      indexBytes,
      observedAt,
      trustRoot,
    );
    return Object.freeze({ snapshot, currentEtag, notModified: false });
  } finally {
    clearTimeout(deadline);
    lifetimeSignal.removeEventListener('abort', abortForLifetime);
  }
}

function pointerForAcceptedSnapshot(
  snapshot: VerifiedSnapshotBytes,
  currentEtag: string,
): WorkshopRegistryLkgPointer {
  return Object.freeze({
    trustDomain: snapshot.handle.identity.trustDomain,
    descriptorSha256: snapshot.descriptorSha256,
    indexSha256: snapshot.handle.identity.indexSha256,
    currentEtag,
  });
}

async function persistVerifiedSnapshotBestEffort(
  storage: WorkshopRegistryCacheStorage | null,
  snapshot: VerifiedSnapshotBytes,
  currentEtag: string,
): Promise<void> {
  try {
    if (!storage) return;
    const pointer = pointerForAcceptedSnapshot(snapshot, currentEtag);
    await writeWorkshopRegistryLkgBytes(
      storage,
      snapshot.handle.identity.trustDomain,
      {
        pointer,
        descriptorBytes: snapshot.descriptorBytes,
        indexBytes: snapshot.indexBytes,
      },
    );
  } catch {
    // LKG persistence never changes the already accepted in-memory snapshot.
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
export async function acceptWorkshopRegistrySnapshotBytes(
  input: WorkshopRegistrySnapshotBytesAcceptanceInput,
): Promise<WorkshopRegistrySnapshotHandle> {
  return readWorkshopRegistryVerifiedSnapshotCapability(
    await acceptWorkshopRegistrySnapshotBytesCapability(input),
  ).handle;
}

export async function acceptWorkshopRegistrySnapshotBytesCapability(
  input: WorkshopRegistrySnapshotBytesAcceptanceInput,
): Promise<WorkshopRegistryVerifiedSnapshotCapability> {
  try {
    const trustRoot = snapshotWorkshopRegistryBuildTrustRoot(
      getWorkshopRegistryBuildTrustRoot(),
    );
    return issueVerifiedSnapshotCapability(await verifyCompleteSnapshotBytes(
      input.descriptorBytes,
      input.indexBytes,
      input.observedAtEpochMilliseconds,
      trustRoot,
    ));
  } catch (error) {
    if (error instanceof RegistrySnapshotFreshnessError) throw error;
    throw new WorkshopRegistrySnapshotUnavailableError();
  }
}

export async function acceptWorkshopRegistrySnapshotBytesValue(
  input: WorkshopRegistrySnapshotBytesAcceptanceInput,
): Promise<WorkshopRegistryVerifiedSnapshotCapabilityValue> {
  return readWorkshopRegistryVerifiedSnapshotCapability(
    await acceptWorkshopRegistrySnapshotBytesCapability(input),
  );
}

export function createWorkshopRegistrySnapshotClient(
  options: WorkshopRegistrySnapshotClientOptions,
): WorkshopRegistrySnapshotClient {
  const currentUrl = validateCurrentUrl(options.currentUrl);
  const trustRoot = snapshotWorkshopRegistryBuildTrustRoot(
    getWorkshopRegistryBuildTrustRoot(),
  );
  const fetchRegistry = resolveFetch(options.fetch);
  const now = options.now ?? Date.now;
  const storage = options.cacheStorage === undefined
    ? getBrowserWorkshopRegistryCacheStorage()
    : options.cacheStorage;
  const lifetimeController = new AbortController();
  const lifetimeSignal = lifetimeController.signal;

  let fixedAcceptance: Promise<WorkshopRegistrySnapshotAcceptance> | null = null;
  const loadOnce = async (): Promise<WorkshopRegistrySnapshotAcceptance> => {
    if (lifetimeSignal.aborted) {
      throw new WorkshopRegistrySnapshotUnavailableError();
    }
    const observedAt = requireObservedAt(now);
    const cached = await tryReadVerifiedLkg(
      storage,
      observedAt,
      trustRoot,
      lifetimeSignal,
    );
    try {
      const current = await fetchCurrentSnapshot(
        currentUrl,
        fetchRegistry,
        cached,
        observedAt,
        trustRoot,
        lifetimeSignal,
      );
      if (lifetimeSignal.aborted) {
        throw new WorkshopRegistrySnapshotUnavailableError();
      }
      current.snapshot.handle.assertFreshAt(requireObservedAt(now));
      if (!current.notModified) {
        void persistVerifiedSnapshotBestEffort(
          storage,
          current.snapshot,
          current.currentEtag,
        );
      }
      return Object.freeze({ handle: current.snapshot.handle, source: 'current' });
    } catch {
      if (lifetimeSignal.aborted) {
        throw new WorkshopRegistrySnapshotUnavailableError();
      }
      if (cached) {
        try {
          cached.snapshot.handle.assertFreshAt(requireObservedAt(now));
          return Object.freeze({
            handle: cached.snapshot.handle,
            source: 'last-known-good',
          });
        } catch {
          // A network check must not extend an LKG beyond its signed expiry.
        }
      }
      throw new WorkshopRegistrySnapshotUnavailableError();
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
