import 'server-only';

import { createHash, type JsonWebKey, type KeyObject } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  encodeRegistryCanonicalJson,
  registrySnapshotDescriptorWireSchemaV1,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
  type RegistrySnapshotDescriptorWireV1,
  type VerifiedRegistryIndex,
} from '@/modules/registry/domain';
import {
  readWorkshopBlobWithinLimit,
  type ServerOwnedBlobPathname,
} from '@/platform/blob';

import type {
  RegistryPublicationHeadRead,
  RegistryPublicationSnapshotRead,
} from './persistence';
import type { RegistryPublicationContext } from './publication-context';
import {
  durableHeadInvalid,
  pointerUncertain,
  serviceError,
  signingConfigurationInvalid,
} from './service-failure';

export type CurrentPointerObservation = Readonly<{
  descriptor: RegistrySnapshotDescriptorWireV1;
  descriptorHash: string;
  canonicalJson: string;
  bytes: Uint8Array;
  etag: string;
}>;

export function canonicalSha256(value: unknown): string {
  return createHash('sha256').update(requireCanonicalJson(value), 'utf8').digest('hex');
}

export function exactCanonical(left: unknown, right: unknown): boolean {
  return requireCanonicalJson(left) === requireCanonicalJson(right);
}

function rawEd25519PublicKey(publicKey: KeyObject): Uint8Array {
  const jwk = publicKey.export({ format: 'jwk' }) as JsonWebKey;
  if (
    publicKey.type !== 'public'
    || publicKey.asymmetricKeyType !== 'ed25519'
    || jwk.kty !== 'OKP'
    || jwk.crv !== 'Ed25519'
    || typeof jwk.x !== 'string'
  ) {
    throw signingConfigurationInvalid();
  }
  const raw = Uint8Array.from(Buffer.from(jwk.x, 'base64url'));
  if (raw.byteLength !== 32) {
    throw signingConfigurationInvalid();
  }
  return raw;
}

export function pointerMatchesDescriptor(
  pointer: CurrentPointerObservation | null,
  descriptor: RegistrySnapshotDescriptorWireV1,
  expectedEtag?: string | null,
): boolean {
  if (pointer === null) return false;
  const encoded = encodeRegistryCanonicalJson(
    registrySnapshotDescriptorWireSchemaV1,
    descriptor,
  );
  return pointer.canonicalJson === encoded.canonicalJson
    && pointer.descriptorHash === canonicalSha256(descriptor)
    && (expectedEtag === undefined || pointer.etag === expectedEtag);
}

/** Reads Registry state only after verifying trust domain, signature and identity. */
export function createVerifiedRegistryReader<Transaction>(
  context: RegistryPublicationContext<Transaction>,
) {
  const {
    registryPersistence,
    runTransaction,
    blobPlatform,
    currentPointerStore,
    signingKeys,
    trustedPublicKeys,
    contentBaseUrl,
  } = context;

  /** Verifies a descriptor signature against this trust domain's public keys. */
  async function verifyDescriptorSignature(
    descriptor: RegistrySnapshotDescriptorWireV1,
    untrusted: () => Error,
  ): Promise<void> {
    const publicKey = trustedPublicKeys.getPublicKey(descriptor.signature.keyId);
    if (!publicKey) throw untrusted();
    await verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(descriptor, {
      trustDomain: descriptor.trustDomain,
      keyId: descriptor.signature.keyId,
      rawPublicKey: rawEd25519PublicKey(publicKey),
    });
  }

  /** Reads the exact Index a verified descriptor names, within the canonical size bound. */
  async function readDescriptorIndex(
    descriptor: RegistrySnapshotDescriptorWireV1,
    unavailable: () => Error,
  ): Promise<VerifiedRegistryIndex> {
    const pathname = descriptor.indexPath as ServerOwnedBlobPathname;
    const indexBlob = await blobPlatform.publicStore.get(pathname, {
      bodyTimeoutMs: 45_000,
    });
    if (
      indexBlob === null
      || indexBlob.metadata.pathname !== pathname
      || indexBlob.metadata.contentType !== 'application/json'
      || indexBlob.metadata.size !== descriptor.indexByteLength
    ) {
      if (indexBlob !== null) await indexBlob.stream.cancel();
      throw unavailable();
    }
    const indexBytes = await readWorkshopBlobWithinLimit(
      indexBlob,
      REGISTRY_INDEX_MAX_CANONICAL_BYTES,
    );
    return verifyRegistryIndexBytesAgainstDescriptorV1(descriptor, indexBytes);
  }

  async function readCurrentPointer(): Promise<CurrentPointerObservation | null> {
    const blob = await currentPointerStore.readFresh({});
    if (blob === null) return null;
    const bytes = await readWorkshopBlobWithinLimit(
      blob,
      REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
    );
    const verified = await decodeRegistrySnapshotDescriptorCanonicalBytesV1(bytes);
    const descriptor = verified.wire;
    const untrusted = () => serviceError(
      'REGISTRY_CURRENT_POINTER_UNTRUSTED',
      'source_integrity',
      false,
      'The Registry current pointer failed trust verification',
    );
    if (
      descriptor.trustDomain !== signingKeys.trustDomain
      || descriptor.contentBaseUrl !== contentBaseUrl
    ) {
      throw untrusted();
    }
    await verifyDescriptorSignature(descriptor, untrusted);
    return Object.freeze({
      descriptor,
      descriptorHash: verified.identity.sha256,
      canonicalJson: verified.identity.canonicalJson,
      bytes: verified.identity.bytes,
      etag: blob.metadata.etag,
    });
  }

  async function readVerifiedCurrentIndex(
    head: RegistryPublicationHeadRead,
    snapshot: RegistryPublicationSnapshotRead,
  ): Promise<Readonly<{
    pointer: CurrentPointerObservation;
    verifiedIndex: VerifiedRegistryIndex;
  }>> {
    const pointer = await readCurrentPointer();
    if (
      pointer === null
      || snapshot.status !== 'published'
      || snapshot.descriptor === null
      || snapshot.snapshotId !== head.snapshotId
      || pointer.etag !== head.currentEtag
      || pointer.descriptorHash !== head.descriptorHash
      || !pointerMatchesDescriptor(pointer, snapshot.descriptor, head.currentEtag)
      || pointer.descriptor.generation !== head.generation
      || pointer.descriptor.indexPath !== head.indexPathname
      || pointer.descriptor.indexSha256 !== head.indexSha256
    ) {
      throw serviceError(
        'REGISTRY_CURRENT_POINTER_DIVERGED',
        'source_integrity',
        false,
        'The Registry current pointer diverged from its durable head',
      );
    }
    const verifiedIndex = await readDescriptorIndex(pointer.descriptor, () => serviceError(
      'REGISTRY_CURRENT_INDEX_UNAVAILABLE',
      'source_integrity',
      false,
      'The Registry current Index failed identity verification',
    ));
    return Object.freeze({ pointer, verifiedIndex });
  }

  async function readVerifiedHistoricalIndex(
    snapshot: RegistryPublicationSnapshotRead,
  ): Promise<VerifiedRegistryIndex> {
    const descriptor = snapshot.descriptor;
    const invalid = () => serviceError(
      'REGISTRY_HISTORICAL_SNAPSHOT_INVALID',
      'source_integrity',
      false,
      'The finalized Registry snapshot failed historical verification',
    );
    if (
      snapshot.status !== 'published'
      || descriptor === null
      || descriptor.trustDomain !== signingKeys.trustDomain
      || descriptor.contentBaseUrl !== contentBaseUrl
      || descriptor.generation !== snapshot.generation
      || descriptor.indexPath !== snapshot.indexPathname
      || descriptor.indexSha256 !== snapshot.indexSha256
      || descriptor.indexByteLength !== snapshot.indexByteLength
      || snapshot.descriptorHash !== canonicalSha256(descriptor)
    ) {
      throw invalid();
    }
    await verifyDescriptorSignature(descriptor, invalid);
    return readDescriptorIndex(descriptor, () => serviceError(
      'REGISTRY_HISTORICAL_INDEX_UNAVAILABLE',
      'source_integrity',
      false,
      'The finalized Registry Index failed historical verification',
    ));
  }

  /** Reads the durable head with its snapshot; a head without one is corrupt. */
  async function readDurableHead(transaction: Transaction): Promise<Readonly<{
    head: RegistryPublicationHeadRead;
    snapshot: RegistryPublicationSnapshotRead;
  }> | null> {
    const head = await registryPersistence.readHead(
      transaction,
      blobPlatform.environment,
    );
    if (head === null) return null;
    const snapshot = await registryPersistence.readSnapshot(transaction, head.snapshotId);
    if (snapshot === null) throw durableHeadInvalid();
    return Object.freeze({ head, snapshot });
  }

  /**
   * Returns the verified current Index, or `empty` only for a Registry that has
   * never published: an orphan pointer or published releases without a durable
   * head require an explicit history migration instead of a fresh bootstrap.
   */
  async function readVerifiedCurrentOrEmpty(): Promise<
    | Readonly<{
        kind: 'current';
        pointer: CurrentPointerObservation;
        verifiedIndex: VerifiedRegistryIndex;
      }>
    | Readonly<{ kind: 'empty' }>
  > {
    const durable = await runTransaction(async (transaction) => (
      await readDurableHead(transaction) ?? Object.freeze({
        hasPublishedReleases: await registryPersistence.hasPublishedReleases(transaction),
      })
    ));
    if ('head' in durable) {
      const current = await readVerifiedCurrentIndex(durable.head, durable.snapshot);
      return Object.freeze({ kind: 'current', ...current });
    }
    const currentPointer = await readCurrentPointer();
    if (currentPointer !== null || durable.hasPublishedReleases) {
      throw serviceError(
        'REGISTRY_BOOTSTRAP_REQUIRES_MIGRATION',
        'configuration',
        false,
        'Registry bootstrap requires an explicit existing-history migration',
      );
    }
    return Object.freeze({ kind: 'empty' });
  }

  async function readVerifiedDurableHeadPointer(): Promise<
    CurrentPointerObservation | null
  > {
    const durable = await runTransaction(readDurableHead);
    if (durable === null) {
      if (await readCurrentPointer() !== null) throw pointerUncertain();
      return null;
    }
    return (await readVerifiedCurrentIndex(durable.head, durable.snapshot)).pointer;
  }

  return Object.freeze({
    readCurrentPointer,
    readVerifiedCurrentIndex,
    readVerifiedHistoricalIndex,
    readVerifiedCurrentOrEmpty,
    readVerifiedDurableHeadPointer,
  });
}

export type VerifiedRegistryReader<Transaction> = ReturnType<
  typeof createVerifiedRegistryReader<Transaction>
>;
