import 'server-only';

import { Buffer } from 'node:buffer';

import {
  readDymodPublicKeyRegistry,
} from '@/modules/dymod/server/public-key-registry';
import {
  publicationDownloadUrlMatchesObjectUrl,
  publicationObjectUrlSchema,
} from '@/modules/publication/domain/shared';
import {
  resolveWorkshopPublicationRuntimeConfiguration,
} from '@/modules/publication/server/runtime-config';
import {
  assertRegistrySnapshotDescriptorFreshAtV1,
  registrySnapshotDescriptorWireSchemaV1,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
  type RegistrySnapshotDescriptorWireV1,
} from '@/modules/registry/domain/snapshot-descriptor';
import {
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  verifyRegistryIndexBytesAgainstDescriptorV1,
} from '@/modules/registry/domain/snapshot-verification';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
} from '@/modules/registry/domain/snapshot-common';
import {
  buildRegistryCurrentBlobPathname,
  isCanonicalWorkshopPrivateObjectUrl,
  readWorkshopBlobWithinLimit,
  type ServerOwnedBlobPathname,
  type WorkshopBlobRead,
  type WorkshopRegistryReadinessBlobPort,
} from '@/platform/blob';
import {
  createWorkshopRegistryReadinessBlobPort,
  resolveWorkshopBlobProviderConfig,
} from '#workshop/provider/blob';

import type { WorkshopMonitoringEnvironment } from './enablement';
import {
  createDrizzleRegistryReadinessDatabasePort,
  type WorkshopRegistryReadinessDatabasePort,
  type WorkshopRegistryReadinessDurableState,
} from './registry-readiness-database';

const REGISTRY_READINESS_DEADLINE_MILLISECONDS = 12_000;

type WorkshopRegistryReadinessProbeOptions = Readonly<{
  blob?: WorkshopRegistryReadinessBlobPort;
  database?: WorkshopRegistryReadinessDatabasePort;
  observedAtEpochMilliseconds?: number;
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

function settleWithinRegistryReadinessDeadline<Value>(
  operation: Promise<Value>,
  signal: AbortSignal,
): Promise<Value> {
  if (signal.aborted) return Promise.reject(readinessDeadlineError());
  return new Promise<Value>((resolve, reject) => {
    const abort = () => {
      reject(readinessDeadlineError());
    };
    signal.addEventListener('abort', abort, { once: true });
    void operation.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', abort);
        reject(error instanceof Error
          ? error
          : readinessError('Workshop Registry readiness operation failed'));
      },
    );
  });
}

function rejectRegistryBlob(
  blob: WorkshopBlobRead,
  object: 'current pointer' | 'public Index',
): never {
  const error = readinessError(
    `Workshop Registry readiness object is invalid: ${object}`,
  );
  try {
    void blob.stream.cancel(error).catch(() => undefined);
  } catch {
    // Keep one stable readiness failure even when provider cleanup also fails.
  }
  throw error;
}

function decodeTrustedPublicKey(value: string): Uint8Array {
  const bytes = Buffer.from(value, 'base64url');
  if (
    bytes.byteLength !== 32
    || bytes.toString('base64url') !== value
  ) {
    throw readinessError('Workshop Registry readiness trust root is invalid');
  }
  return Uint8Array.from(bytes);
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

async function readCurrentRegistryDescriptor(
  blobPort: WorkshopRegistryReadinessBlobPort,
  signal: AbortSignal,
): Promise<VerifiedCurrentRegistryPointer> {
  const current = await settleWithinRegistryReadinessDeadline(
    blobPort.readCurrentPointerFresh({
      bodyTimeoutMs: REGISTRY_READINESS_DEADLINE_MILLISECONDS,
      signal,
    }),
    signal,
  );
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
    return rejectRegistryBlob(current, 'current pointer');
  }
  const bytes = await settleWithinRegistryReadinessDeadline(
    readWorkshopBlobWithinLimit(
      current,
      REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
    ),
    signal,
  );
  const verified = await settleWithinRegistryReadinessDeadline(
    decodeRegistrySnapshotDescriptorCanonicalBytesV1(bytes),
    signal,
  );
  return Object.freeze({
    descriptor: verified.wire,
    descriptorHash: verified.identity.sha256,
    currentEtag: current.metadata.etag,
  });
}

async function readAuthenticatedRegistryIndex(
  blobPort: WorkshopRegistryReadinessBlobPort,
  descriptor: RegistrySnapshotDescriptorWireV1,
  durableIndex: WorkshopRegistryReadinessDurableState['indexObject'],
  publicOrigin: string,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const pathname = descriptor.indexPath as ServerOwnedBlobPathname;
  const index = await settleWithinRegistryReadinessDeadline(
    blobPort.readPublicIndexFresh(pathname, {
      bodyTimeoutMs: REGISTRY_READINESS_DEADLINE_MILLISECONDS,
      signal,
    }),
    signal,
  );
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
    || index.metadata.url !== durableIndex.url
    || index.metadata.etag !== durableIndex.etag
    || !downloadUrlMatchesExpectedObject(
      expectedUrl,
      index.metadata.downloadUrl,
    )
  ) {
    return rejectRegistryBlob(index, 'public Index');
  }
  return settleWithinRegistryReadinessDeadline(
    readWorkshopBlobWithinLimit(
      index,
      REGISTRY_INDEX_MAX_CANONICAL_BYTES,
    ),
    signal,
  );
}

async function readDurableRegistryState(
  database: WorkshopRegistryReadinessDatabasePort,
  signal: AbortSignal,
): Promise<WorkshopRegistryReadinessDurableState> {
  const durable = await settleWithinRegistryReadinessDeadline(
    database.readCurrentState({ signal }),
    signal,
  );
  if (durable === null) {
    throw readinessError('Workshop Registry durable head is unavailable');
  }
  return durable;
}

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
  let durableDescriptor: RegistrySnapshotDescriptorWireV1;
  try {
    durableDescriptor = registrySnapshotDescriptorWireSchemaV1.parse(
      durable.snapshot.descriptorEnvelope,
    );
  } catch (cause) {
    throw readinessError('Workshop Registry durable state is invalid', { cause });
  }
  const descriptorMatchesPointer = JSON.stringify(durableDescriptor)
    === JSON.stringify(descriptor);

  if (
    durable.head.trustDomain !== trustDomain
    || durable.snapshot.environment !== environment
    || durable.snapshot.trustDomain !== trustDomain
    || durable.indexObject.environment !== environment
    || durable.indexObject.trustDomain !== trustDomain
    || durable.head.snapshotId !== durable.snapshot.snapshotId
    || durable.snapshot.indexObjectId !== durable.indexObject.objectId
    || durable.snapshot.status !== 'published'
    || durable.indexObject.kind !== 'index'
    || durable.indexObject.status !== 'verified'
    || durable.snapshot.generation !== descriptor.generation
    || durable.snapshot.descriptorHash !== pointer.descriptorHash
    || !descriptorMatchesPointer
    || durable.snapshot.publishedPointerEtag !== pointer.currentEtag
    || durable.snapshot.indexPathname !== descriptor.indexPath
    || durable.indexObject.pathname !== descriptor.indexPath
    || durable.snapshot.indexSha256 !== descriptor.indexSha256
    || durable.indexObject.canonicalSha256 !== descriptor.indexSha256
    || durable.snapshot.indexByteLength !== descriptor.indexByteLength
    || durable.indexObject.canonicalByteLength !== descriptor.indexByteLength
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
            head: durable.head,
            snapshot: {
              snapshotId: durable.snapshot.snapshotId,
              indexObjectId: durable.snapshot.indexObjectId,
              environment: durable.snapshot.environment,
              trustDomain: durable.snapshot.trustDomain,
              generation: durable.snapshot.generation,
              indexPathname: durable.snapshot.indexPathname,
              indexSha256: durable.snapshot.indexSha256,
              indexByteLength: durable.snapshot.indexByteLength,
              status: durable.snapshot.status,
              descriptorHash: durable.snapshot.descriptorHash,
              publishedPointerEtag: durable.snapshot.publishedPointerEtag,
            },
            indexObject: durable.indexObject,
            descriptor: registryDescriptorDiagnostics(durableDescriptor),
          },
          descriptorMatchesPointer,
        },
      },
    );
  }
}

/**
 * Reads one independent, uncached Registry generation through the durable
 * database head and both provider credentials. No verified snapshot cache or
 * anonymous public URL participates in this readiness decision.
 */
export async function probeWorkshopRegistryReadiness(
  environment: WorkshopMonitoringEnvironment = process.env,
  options?: WorkshopRegistryReadinessProbeOptions,
): Promise<void> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    REGISTRY_READINESS_DEADLINE_MILLISECONDS,
  );
  try {
    const publication = resolveWorkshopPublicationRuntimeConfiguration(
      environment,
    );
    const blobConfig = resolveWorkshopBlobProviderConfig(environment);
    const blobPort = options?.blob
      ?? createWorkshopRegistryReadinessBlobPort(blobConfig);
    const databasePort = options?.database
      ?? createDrizzleRegistryReadinessDatabasePort(environment);
    const observedAtEpochMilliseconds = options?.observedAtEpochMilliseconds
      ?? Date.now();
    const publicKeys = readDymodPublicKeyRegistry(environment).data;
    if (
      blobConfig.environment !== publication.environment
      || blobPort.environment !== publication.environment
      || databasePort.environment !== publication.environment
      || publicKeys.trustDomain !== publication.trustDomain
    ) {
      throw readinessError('Workshop Registry readiness environment is invalid');
    }

    const [durable, pointer] = await Promise.all([
      readDurableRegistryState(databasePort, controller.signal),
      readCurrentRegistryDescriptor(blobPort, controller.signal),
    ]);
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
    await settleWithinRegistryReadinessDeadline(
      verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(
        descriptor,
        {
          trustDomain: publication.trustDomain,
          keyId: descriptor.signature.keyId,
          rawPublicKey: decodeTrustedPublicKey(trustedKey.value),
        },
      ),
      controller.signal,
    );
    assertRegistrySnapshotDescriptorFreshAtV1(
      descriptor,
      observedAtEpochMilliseconds,
    );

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

    const indexBytes = await readAuthenticatedRegistryIndex(
      blobPort,
      descriptor,
      durable.indexObject,
      publication.publicOrigin,
      controller.signal,
    );
    await settleWithinRegistryReadinessDeadline(
      verifyRegistryIndexBytesAgainstDescriptorV1(
        descriptor,
        indexBytes,
      ),
      controller.signal,
    );
  } catch (error) {
    if (error instanceof WorkshopRegistryReadinessError) {
      throw error;
    }
    throw readinessError('Workshop Registry readiness verification failed', {
      cause: error,
    });
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}
