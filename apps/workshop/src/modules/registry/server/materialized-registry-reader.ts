import 'server-only';

import {
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  registryContentBaseUrlSchema,
  registrySignatureSchemaV1,
  registryTrustDomainSchema,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
  type RegistryIndexWireV1,
  type RegistrySnapshotDescriptorWireV1,
  type RegistryTrustDomain,
} from '@/modules/registry/domain';

export type MaterializedRegistryFetchOptions = Readonly<{
  cache: 'no-store' | 'force-cache';
}>;

export type MaterializedRegistryByteFetcher = (
  url: string,
  options: MaterializedRegistryFetchOptions,
) => Promise<Uint8Array>;

export type MaterializedRegistryCurrentPointerReader = () => Promise<Uint8Array>;

export type MaterializedRegistryTrustKey = Readonly<{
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
  index: RegistryIndexWireV1;
}>;

export type MaterializedRegistryReader = () => Promise<MaterializedRegistrySnapshot>;

export class MaterializedRegistryReadError extends Error {
  readonly code = 'MATERIALIZED_REGISTRY_READ_FAILED' as const;

  constructor() {
    super('Materialized Registry is unavailable');
    this.name = 'MaterializedRegistryReadError';
  }
}

export type MaterializedRegistryReaderOptions = Readonly<{
  readCurrentPointer: MaterializedRegistryCurrentPointerReader;
  fetchImmutableBytes: MaterializedRegistryByteFetcher;
  /** Must be imported from the Workshop build's domain-specific key allowlist. */
  builtInTrustRoot: MaterializedRegistryBuiltInTrustRoot;
}>;

type StableTrustRoot = Readonly<{
  trustDomain: RegistryTrustDomain;
  contentBaseUrl: string;
  keys: ReadonlyMap<string, Uint8Array>;
}>;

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
    throw new MaterializedRegistryReadError();
  }

  const resolved = new URL(descriptor.indexPath, descriptor.contentBaseUrl).toString();
  if (resolved !== `${trustRoot.contentBaseUrl}${descriptor.indexPath}`) {
    throw new MaterializedRegistryReadError();
  }
  return resolved;
}

function assertDescriptorHasStarted(descriptor: RegistrySnapshotDescriptorWireV1): void {
  if (Date.now() < Date.parse(descriptor.createdAt)) {
    throw new MaterializedRegistryReadError();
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
): MaterializedRegistryReader {
  if (typeof options.readCurrentPointer !== 'function') {
    throw new TypeError('Materialized Registry current pointer reader is invalid');
  }
  if (typeof options.fetchImmutableBytes !== 'function') {
    throw new TypeError('Materialized Registry immutable byte fetcher is invalid');
  }
  const readCurrentPointer = options.readCurrentPointer;
  const fetchImmutableBytes = options.fetchImmutableBytes;
  const trustRoot = snapshotTrustRoot(options.builtInTrustRoot);

  return async function loadMaterializedRegistry(): Promise<MaterializedRegistrySnapshot> {
    try {
      const descriptorBytes = await readCurrentPointer();
      const verifiedDescriptor = await decodeRegistrySnapshotDescriptorCanonicalBytesV1(
        descriptorBytes,
      );
      const descriptor = verifiedDescriptor.wire;
      const indexUrl = resolveAuthenticatedIndexUrl(descriptor, trustRoot);
      const rawPublicKey = trustRoot.keys.get(descriptor.signature.keyId);
      if (!rawPublicKey) throw new MaterializedRegistryReadError();

      await verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(descriptor, {
        trustDomain: trustRoot.trustDomain,
        keyId: descriptor.signature.keyId,
        rawPublicKey,
      });
      assertDescriptorHasStarted(descriptor);

      const indexBytes = await fetchImmutableBytes(
        indexUrl,
        Object.freeze({ cache: 'force-cache' }),
      );
      const verifiedIndex = await verifyRegistryIndexBytesAgainstDescriptorV1(
        descriptor,
        indexBytes,
      );

      return Object.freeze({
        descriptor,
        index: verifiedIndex.wire,
      });
    } catch {
      // Never expose provider URLs, response bodies, key IDs, or verifier detail
      // through the public read-model boundary.
      throw new MaterializedRegistryReadError();
    }
  };
}
