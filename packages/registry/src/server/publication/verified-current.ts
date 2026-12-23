import 'server-only';

import { type JsonWebKey, type KeyObject } from 'node:crypto';


import {
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  type VerifiedRegistryIndex,
  encodeRegistryCanonicalJson,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
} from '@daoyuan/domain/registry/snapshot';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  registrySnapshotDescriptorWireSchemaV1,
  type RegistrySnapshotDescriptorWireV1,
} from '@daoyuan/domain/registry/authority';
import {
  readWorkshopBlobWithinLimit,
  type ServerOwnedBlobPathname,
} from '@daoyuan/blob/workshop';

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
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

export type CurrentPointerObservation = Readonly<{
  descriptor: RegistrySnapshotDescriptorWireV1;
  descriptorHash: string;
  canonicalJson: string;
  etag: string;
}>;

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
    && pointer.descriptorHash === canonicalJsonSha256(descriptor)
    && (expectedEtag === undefined || pointer.etag === expectedEtag);
}

/** Which durable and pointer state a Registry holds, observed without verifying it. */
type RegistryHistoryObservation = Readonly<{
  durableHead: boolean;
  publishedReleases: boolean;
  currentPointer: boolean;
}>;

/**
 * A Registry with a durable head is read through its verified current Index.
 * Without one it is `empty` only if it has never published: an orphan pointer
 * or published releases require an explicit history migration instead of a
 * fresh bootstrap.
 */
export function classifyRegistryHistory(observed: RegistryHistoryObservation): 'current' | 'empty' {
  if (observed.durableHead) return 'current';
  if (observed.currentPointer || observed.publishedReleases) {
    throw serviceError(
      'REGISTRY_BOOTSTRAP_REQUIRES_MIGRATION',
      'configuration',
      false,
      'Registry bootstrap requires an explicit existing-history migration',
    );
  }
  return 'empty';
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
  const verifyDescriptorSignature = Effect.fn('registry.publication.verify-descriptor-signature')(function* (
    descriptor: RegistrySnapshotDescriptorWireV1,
    untrusted: () => Error,
  ): Effect.fn.Return<void, unknown> {
    const publicKey = trustedPublicKeys.getPublicKey(descriptor.signature.keyId);
    if (!publicKey) return yield* Effect.fail(untrusted());
    yield* portStep(() => verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(descriptor, {
      trustDomain: descriptor.trustDomain,
      keyId: descriptor.signature.keyId,
      rawPublicKey: rawEd25519PublicKey(publicKey),
    }));
  });

  /** Reads the exact Index a verified descriptor names, within the canonical size bound. */
  const readDescriptorIndex = Effect.fn('registry.publication.read-descriptor-index')(function* (
    descriptor: RegistrySnapshotDescriptorWireV1,
    unavailable: () => Error,
  ): Effect.fn.Return<VerifiedRegistryIndex, unknown> {
    const pathname = descriptor.indexPath as ServerOwnedBlobPathname;
    const indexBlob = yield* awaitPort(blobPlatform.publicStore.get(pathname, {
      bodyTimeoutMs: 45_000,
    }));
    if (
      indexBlob === null
      || indexBlob.metadata.pathname !== pathname
      || indexBlob.metadata.contentType !== 'application/json'
      || indexBlob.metadata.size !== descriptor.indexByteLength
    ) {
      if (indexBlob !== null) yield* awaitPort(indexBlob.stream.cancel());
      return yield* Effect.fail(unavailable());
    }
    const indexBytes = yield* awaitPort(readWorkshopBlobWithinLimit(
      indexBlob,
      REGISTRY_INDEX_MAX_CANONICAL_BYTES,
    ));
    return yield* awaitPort(verifyRegistryIndexBytesAgainstDescriptorV1(descriptor, indexBytes));
  });

  const readCurrentPointer = Effect.fn('registry.publication.read-current-pointer')(function* (): Effect.fn.Return<CurrentPointerObservation | null, unknown> {
    const blob = yield* awaitPort(currentPointerStore.readFresh({}));
    if (blob === null) return null;
    const bytes = yield* awaitPort(readWorkshopBlobWithinLimit(
      blob,
      REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
    ));
    const verified = yield* awaitPort(decodeRegistrySnapshotDescriptorCanonicalBytesV1(bytes));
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
      return yield* Effect.fail(untrusted());
    }
    yield* verifyDescriptorSignature(descriptor, untrusted);
    return Object.freeze({
      descriptor,
      descriptorHash: verified.identity.sha256,
      canonicalJson: verified.identity.canonicalJson,
      etag: blob.metadata.etag,
    });
  });

  const readVerifiedCurrentIndex = Effect.fn('registry.publication.read-verified-current-index')(function* (
    head: RegistryPublicationHeadRead,
    snapshot: RegistryPublicationSnapshotRead,
  ): Effect.fn.Return<Readonly<{
    pointer: CurrentPointerObservation;
    verifiedIndex: VerifiedRegistryIndex;
  }>, unknown> {
    const pointer = yield* readCurrentPointer();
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
      return yield* Effect.fail(serviceError(
        'REGISTRY_CURRENT_POINTER_DIVERGED',
        'source_integrity',
        false,
        'The Registry current pointer diverged from its durable head',
      ));
    }
    const verifiedIndex = yield* readDescriptorIndex(pointer.descriptor, () => serviceError(
      'REGISTRY_CURRENT_INDEX_UNAVAILABLE',
      'source_integrity',
      false,
      'The Registry current Index failed identity verification',
    ));
    return Object.freeze({ pointer, verifiedIndex });
  });

  /** Reads the durable head with its snapshot; a head without one is corrupt. */
  const readDurableHead = Effect.fn('registry.publication.read-durable-head')(function* (transaction: Transaction): Effect.fn.Return<Readonly<{
    head: RegistryPublicationHeadRead;
    snapshot: RegistryPublicationSnapshotRead;
  }> | null, unknown> {
    const head = yield* awaitPort(registryPersistence.readHead(
      transaction,
      blobPlatform.environment,
    ));
    if (head === null) return null;
    const snapshot = yield* awaitPort(registryPersistence.readSnapshot(transaction, head.snapshotId));
    if (snapshot === null) return yield* Effect.fail(durableHeadInvalid());
    return Object.freeze({ head, snapshot });
  });

  /**
   * Returns the verified current Index, or `empty` only for a Registry that has
   * never published: an orphan pointer or published releases without a durable
   * head require an explicit history migration instead of a fresh bootstrap.
   */
  const readVerifiedCurrentOrEmpty = Effect.fn('registry.publication.read-verified-current-or-empty')(function* (): Effect.fn.Return<| Readonly<{
        kind: 'current';
        pointer: CurrentPointerObservation;
        verifiedIndex: VerifiedRegistryIndex;
      }>
    | Readonly<{ kind: 'empty' }>, unknown> {
    const durable = yield* awaitPort(runTransaction((transaction) => runPromise(Effect.gen(function* () {
  return (
      (yield* readDurableHead(transaction)) ?? Object.freeze({
        hasPublishedReleases: (yield* awaitPort(registryPersistence.hasPublishedReleases(transaction))),
      })
    );
}))));
    if ('head' in durable) {
      const current = yield* readVerifiedCurrentIndex(durable.head, durable.snapshot);
      return Object.freeze({ kind: 'current', ...current });
    }
    const currentPointer = (yield* readCurrentPointer()) !== null;
    yield* Effect.try({
      try: () => classifyRegistryHistory({
        durableHead: false,
        publishedReleases: durable.hasPublishedReleases,
        currentPointer,
      }),
      catch: (cause) => cause,
    });
    return Object.freeze({ kind: 'empty' });
  });

  const verifyDurableHeadPointer = Effect.fn('registry.publication.verify-durable-head-pointer')(function* (): Effect.fn.Return<void, unknown> {
    const durable = yield* awaitPort(runTransaction((transaction) => runPromise(readDurableHead(transaction))));
    if (durable === null) {
      if ((yield* readCurrentPointer()) !== null) return yield* Effect.fail(pointerUncertain());
      return;
    }
    yield* readVerifiedCurrentIndex(durable.head, durable.snapshot);
  });

  return Object.freeze({
    readCurrentPointer,
    readVerifiedCurrentOrEmpty,
    verifyDurableHeadPointer,
  });
}

export type VerifiedRegistryReader<Transaction> = ReturnType<
  typeof createVerifiedRegistryReader<Transaction>
>;
