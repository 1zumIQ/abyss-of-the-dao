import 'server-only';
import * as Effect from 'effect/Effect';
import type { EffectRunner } from '@daoyuan/effect-kit/run';
import { runServerEffect } from '@daoyuan/monitoring/effect';

import { decodeCanonicalBase64Url } from '@daoyuan/schema/base64';
import type { DymodPublicKeyRegistryDataV1 } from '@daoyuan/domain/dymod/key-registry';
import {
  publicationDownloadUrlMatchesObjectUrl,
  publicationObjectUrlSchema,
} from '@daoyuan/publication/domain/shared';
import {
  assertRegistrySnapshotDescriptorFreshAtV1,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  verifyRegistryIndexBytesAgainstDescriptorV1,
} from '@daoyuan/domain/registry/snapshot';
import {
  registrySnapshotDescriptorWireSchemaV1,
  type RegistrySnapshotDescriptorWireV1,
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
} from '@daoyuan/domain/registry/authority';
import {
  buildRegistryCurrentBlobPathname,
  readWorkshopBlobWithinLimit,
  type ServerOwnedBlobPathname,
  type WorkshopBlobRead,
  type WorkshopRegistryReadinessBlobPort,
} from '@daoyuan/blob/workshop';
import {
  isCanonicalWorkshopPrivateObjectUrl,
} from '@daoyuan/domain/assets/object-url';

import type {
  WorkshopRegistryReadinessDatabasePort,
  WorkshopRegistryReadinessDurableState,
} from './database';

const REGISTRY_READINESS_DEADLINE_MILLISECONDS = 12_000;

type RegistryReadinessEnvironment = 'preview' | 'production';

/** The deployment's resolved Registry trust boundary and provider ports. */
export type WorkshopRegistryReadinessConfiguration = Readonly<{
  publication: Readonly<{
    environment: RegistryReadinessEnvironment;
    trustDomain: RegistryReadinessEnvironment;
    publicOrigin: string;
  }>;
  /** The environment of the Blob provider configuration the port was built from. */
  blobEnvironment: RegistryReadinessEnvironment;
  blob: WorkshopRegistryReadinessBlobPort;
  database: WorkshopRegistryReadinessDatabasePort;
  publicKeys: DymodPublicKeyRegistryDataV1;
}>;

class WorkshopRegistryReadinessError extends TypeError {}

function readinessError(
  message: string,
  options?: ErrorOptions,
): WorkshopRegistryReadinessError {
  return new WorkshopRegistryReadinessError(message, options);
}

function readinessDeadlineError(): WorkshopRegistryReadinessError {
  return readinessError('Workshop Registry readiness deadline exceeded');
}

/**
 * One provider or verification step. The probe's deadline interrupts it even
 * when the provider ignores its AbortSignal; a rejection that is not an Error
 * becomes a readiness failure.
 */
function readinessStep<Value>(operation: () => PromiseLike<Value>): Effect.Effect<Value, unknown> {
  return Effect.tryPromise({
    try: operation,
    catch: (error) => error instanceof Error
      ? error
      : readinessError('Workshop Registry readiness operation failed'),
  });
}

function rejectRegistryBlob(
  blob: WorkshopBlobRead,
  object: 'current pointer' | 'public Index',
): Effect.Effect<never, WorkshopRegistryReadinessError> {
  const error = readinessError(
    `Workshop Registry readiness object is invalid: ${object}`,
  );
  // Cancel the body without waiting: the readiness failure stays the one
  // stable error even when provider cleanup also fails.
  return Effect.forkDetach(Effect.ignore(readinessStep(() => blob.stream.cancel(error))), { startImmediately: true }).pipe(
    Effect.andThen(Effect.fail(error)),
  );
}

function decodeTrustedPublicKey(value: string): Uint8Array {
  const bytes = decodeCanonicalBase64Url(value);
  if (bytes?.byteLength !== 32) {
    throw readinessError('Workshop Registry readiness trust root is invalid');
  }
  return bytes;
}

function downloadUrlMatchesExpectedObject(
  objectUrl: string,
  downloadUrl: string,
): boolean {
  try {
    return publicationDownloadUrlMatchesObjectUrl(objectUrl, downloadUrl);
  } catch {
    return false;
  }
}

type VerifiedCurrentRegistryPointer = Readonly<{
  descriptor: RegistrySnapshotDescriptorWireV1;
  descriptorHash: string;
  currentEtag: string;
}>;

const readCurrentRegistryDescriptor = Effect.fn('registry.readiness.read-current-pointer')(function* (
  blobPort: WorkshopRegistryReadinessBlobPort,
  signal: AbortSignal,
): Effect.fn.Return<VerifiedCurrentRegistryPointer, unknown> {
  const current = yield* readinessStep(() => blobPort.readCurrentPointerFresh({
    bodyTimeoutMs: REGISTRY_READINESS_DEADLINE_MILLISECONDS,
    signal,
  }));
  if (current === null) {
    throw readinessError('Workshop Registry current pointer is unavailable');
  }
  if (
    current.metadata.pathname !== buildRegistryCurrentBlobPathname()
    || current.metadata.contentType !== 'application/json'
    || !isCanonicalWorkshopPrivateObjectUrl(
      current.metadata.url,
      current.metadata.pathname,
    )
  ) {
    return yield* rejectRegistryBlob(current, 'current pointer');
  }
  const bytes = yield* readinessStep(() => readWorkshopBlobWithinLimit(
    current,
    REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  ));
  const verified = yield* readinessStep(() => decodeRegistrySnapshotDescriptorCanonicalBytesV1(bytes));
  return Object.freeze({
    descriptor: verified.wire,
    descriptorHash: verified.identity.sha256,
    currentEtag: current.metadata.etag,
  });
});

const readAuthenticatedRegistryIndex = Effect.fn('registry.readiness.read-index')(function* (
  blobPort: WorkshopRegistryReadinessBlobPort,
  descriptor: RegistrySnapshotDescriptorWireV1,
  durableIndex: WorkshopRegistryReadinessDurableState['indexObject'],
  publicOrigin: string,
  signal: AbortSignal,
): Effect.fn.Return<Uint8Array, unknown> {
  const pathname = descriptor.indexPath as ServerOwnedBlobPathname;
  const index = yield* readinessStep(() => blobPort.readPublicIndexFresh(pathname, {
    bodyTimeoutMs: REGISTRY_READINESS_DEADLINE_MILLISECONDS,
    signal,
  }));
  if (index === null) {
    throw readinessError('Workshop Registry Index is unavailable');
  }
  const expectedUrl = publicationObjectUrlSchema.parse(
    `${publicOrigin}/${descriptor.indexPath}`,
  );
  if (
    index.metadata.pathname !== descriptor.indexPath
    || index.metadata.contentType !== 'application/json'
    || index.metadata.size !== descriptor.indexByteLength
    || index.metadata.url !== expectedUrl
    || index.metadata.etag !== durableIndex.etag
    || !downloadUrlMatchesExpectedObject(
      expectedUrl,
      index.metadata.downloadUrl,
    )
  ) {
    return yield* rejectRegistryBlob(index, 'public Index');
  }
  return yield* readinessStep(() => readWorkshopBlobWithinLimit(
    index,
    REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  ));
});

const readDurableRegistryState = Effect.fn('registry.readiness.read-durable-state')(function* (
  database: WorkshopRegistryReadinessDatabasePort,
  signal: AbortSignal,
  generation?: string,
): Effect.fn.Return<WorkshopRegistryReadinessDurableState, unknown> {
  const durable = yield* readinessStep(
    () => database.readState({ signal, ...(generation === undefined ? {} : { generation }) }),
  );
  if (durable === null) {
    throw readinessError('Workshop Registry durable snapshot is unavailable');
  }
  return durable;
});

function registryDescriptorDiagnostics(
  descriptor: RegistrySnapshotDescriptorWireV1,
) {
  const { signature, ...payload } = descriptor;
  return {
    ...payload,
    algorithm: signature.algorithm,
    keyId: signature.keyId,
  };
}

function assertDurableRegistryStateMatchesPointer(
  durable: WorkshopRegistryReadinessDurableState,
  pointer: VerifiedCurrentRegistryPointer,
  environment: 'preview' | 'production',
  trustDomain: 'preview' | 'production',
  expectedIndexUrl: string,
): void {
  const { descriptor } = pointer;
  const { descriptorEnvelope, ...durableSnapshot } = durable.snapshot;
  let durableDescriptor: RegistrySnapshotDescriptorWireV1;
  try {
    durableDescriptor = registrySnapshotDescriptorWireSchemaV1.parse(descriptorEnvelope);
  } catch (cause) {
    throw readinessError('Workshop Registry durable state is invalid', { cause });
  }
  const descriptorMatchesPointer = JSON.stringify(durableDescriptor)
    === JSON.stringify(descriptor);

  if (
    durable.snapshot.status !== 'published'
    || durable.indexObject.kind !== 'index'
    || durable.indexObject.status !== 'verified'
    || durable.indexObject.pathname !== descriptor.indexPath
    || durable.indexObject.canonicalSha256 !== descriptor.indexSha256
    || durable.indexObject.canonicalByteLength !== descriptor.indexByteLength
    || durable.snapshot.descriptorHash !== pointer.descriptorHash
    || !descriptorMatchesPointer
    || durable.snapshot.publishedPointerEtag !== pointer.currentEtag
    || durable.indexObject.url !== expectedIndexUrl
    || durable.indexObject.etag === null
  ) {
    throw Object.assign(
      readinessError('Workshop Registry durable state is invalid'),
      {
        registryState: {
          expected: { environment, trustDomain, indexUrl: expectedIndexUrl },
          pointer: {
            descriptorHash: pointer.descriptorHash,
            currentEtag: pointer.currentEtag,
            descriptor: registryDescriptorDiagnostics(descriptor),
          },
          durable: {
            snapshot: durableSnapshot,
            indexObject: durable.indexObject,
            descriptor: registryDescriptorDiagnostics(durableDescriptor),
          },
          descriptorMatchesPointer,
        },
      },
    );
  }
}

const probeRegistryReadiness = Effect.fn('registry.readiness.probe')(function* (
  resolveConfiguration: () => WorkshopRegistryReadinessConfiguration,
  observedAtEpochMilliseconds: number,
  signal: AbortSignal,
): Effect.fn.Return<void, unknown> {
  const {
    publication,
    blobEnvironment,
    blob: blobPort,
    database: databasePort,
    publicKeys,
  } = resolveConfiguration();
  if (
    blobEnvironment !== publication.environment
    || blobPort.environment !== publication.environment
    || databasePort.environment !== publication.environment
    || publicKeys.trustDomain !== publication.trustDomain
  ) {
    throw readinessError('Workshop Registry readiness environment is invalid');
  }

  // Sample the durable lower bound before reading the mutable pointer. If a
  // publication advances it, pin that exact generation instead of comparing
  // two independent latest reads. Published snapshots remain immutable even
  // when another publication has already advanced the head again.
  let durable = yield* readDurableRegistryState(databasePort, signal);
  const pointer = yield* readCurrentRegistryDescriptor(blobPort, signal);
  const { descriptor } = pointer;
  const expectedContentBaseUrl = `${publication.publicOrigin}/`;
  const trustedKey = publicKeys.keys[descriptor.signature.keyId];
  if (
    descriptor.trustDomain !== publication.trustDomain
    || descriptor.contentBaseUrl !== expectedContentBaseUrl
    || trustedKey === undefined
  ) {
    throw readinessError('Workshop Registry readiness trust boundary is invalid');
  }
  yield* readinessStep(() => verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(
    descriptor,
    {
      trustDomain: publication.trustDomain,
      keyId: descriptor.signature.keyId,
      rawPublicKey: decodeTrustedPublicKey(trustedKey.value),
    },
  ));
  assertRegistrySnapshotDescriptorFreshAtV1(
    descriptor,
    observedAtEpochMilliseconds,
  );

  if (BigInt(descriptor.generation) > BigInt(durable.snapshot.generation)) {
    durable = yield* readDurableRegistryState(databasePort, signal, descriptor.generation);
  }

  const expectedIndexUrl = publicationObjectUrlSchema.parse(
    `${publication.publicOrigin}/${descriptor.indexPath}`,
  );
  assertDurableRegistryStateMatchesPointer(
    durable,
    pointer,
    publication.environment,
    publication.trustDomain,
    expectedIndexUrl,
  );

  const indexBytes = yield* readAuthenticatedRegistryIndex(
    blobPort,
    descriptor,
    durable.indexObject,
    publication.publicOrigin,
    signal,
  );
  yield* readinessStep(() => verifyRegistryIndexBytesAgainstDescriptorV1(
    descriptor,
    indexBytes,
  ));
});

/**
 * Audits one uncached, finalized Registry generation using a durable lower
 * bound and the exact generation observed by the pointer. No verified snapshot cache or
 * anonymous public URL participates in this readiness decision.
 */
export function probeWorkshopRegistryReadiness(
  /** Resolved inside the probe, so configuration failures are readiness failures. */
  resolveConfiguration: () => WorkshopRegistryReadinessConfiguration,
  observedAtEpochMilliseconds: number = Date.now(),
  /** Runs the probe's deadline; tests pass a runner with a virtual clock. */
  { runner }: Readonly<{ runner?: EffectRunner }> = {},
): Promise<void> {
  // Every provider read shares one signal, which the deadline or the end of the probe aborts.
  const probe = Effect.suspend(() => {
    const controller = new AbortController();
    return probeRegistryReadiness(resolveConfiguration, observedAtEpochMilliseconds, controller.signal).pipe(
      Effect.timeoutOrElse({
        duration: REGISTRY_READINESS_DEADLINE_MILLISECONDS,
        orElse: () => Effect.fail(readinessDeadlineError()),
      }),
      Effect.ensuring(Effect.sync(() => controller.abort())),
    );
  }).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.mapError((error) => error instanceof WorkshopRegistryReadinessError
      ? error
      : readinessError('Workshop Registry readiness verification failed', { cause: error })),
  );
  return runServerEffect(probe, runner === undefined ? {} : { runner });
}
