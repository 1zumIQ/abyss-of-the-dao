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
  readWorkshopBlobWithinLimit,
  type ServerOwnedBlobPathname,
  type WorkshopBlobRead,
  type WorkshopRegistryReadinessBlobPort,
} from '@/platform/blob';
import {
  resolveWorkshopRuntimeBlobConfig,
} from '@/platform/blob/server/runtime-config';
import {
  createVercelRegistryReadinessBlobPort,
} from '@/platform/blob/server/vercel-blob-adapter';

import type { WorkshopMonitoringEnvironment } from './enablement';

const REGISTRY_READINESS_DEADLINE_MILLISECONDS = 30_000;

export type WorkshopRegistryReadinessProbeOptions = Readonly<{
  blob: WorkshopRegistryReadinessBlobPort;
  observedAtEpochMilliseconds: number;
}>;

function readinessDeadlineError(): TypeError {
  return new TypeError('Workshop Registry readiness deadline exceeded');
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
          : new TypeError('Workshop Registry readiness operation failed'));
      },
    );
  });
}

function rejectRegistryBlob(
  blob: WorkshopBlobRead,
): never {
  const error = new TypeError('Workshop Registry readiness object is invalid');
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
    throw new TypeError('Workshop Registry readiness trust root is invalid');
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

async function readCurrentRegistryDescriptor(
  blobPort: WorkshopRegistryReadinessBlobPort,
  signal: AbortSignal,
): Promise<RegistrySnapshotDescriptorWireV1> {
  const current = await settleWithinRegistryReadinessDeadline(
    blobPort.readCurrentPointerFresh({
      bodyTimeoutMs: REGISTRY_READINESS_DEADLINE_MILLISECONDS,
      signal,
    }),
    signal,
  );
  if (current === null) {
    throw new TypeError('Workshop Registry current pointer is unavailable');
  }
  if (
    current.metadata.pathname !== buildRegistryCurrentBlobPathname()
    || current.metadata.contentType !== 'application/json'
  ) {
    return rejectRegistryBlob(current);
  }
  const bytes = await settleWithinRegistryReadinessDeadline(
    readWorkshopBlobWithinLimit(
      current,
      REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
    ),
    signal,
  );
  return (await settleWithinRegistryReadinessDeadline(
    decodeRegistrySnapshotDescriptorCanonicalBytesV1(bytes),
    signal,
  )).wire;
}

async function readAuthenticatedRegistryIndex(
  blobPort: WorkshopRegistryReadinessBlobPort,
  descriptor: RegistrySnapshotDescriptorWireV1,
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
    throw new TypeError('Workshop Registry Index is unavailable');
  }
  const expectedUrl = publicationObjectUrlSchema.parse(
    `${publicOrigin}/${descriptor.indexPath}`,
  );
  if (
    index.metadata.pathname !== descriptor.indexPath
    || index.metadata.contentType !== 'application/json'
    || index.metadata.size !== descriptor.indexByteLength
    || index.metadata.url !== expectedUrl
    || !downloadUrlMatchesExpectedObject(
      expectedUrl,
      index.metadata.downloadUrl,
    )
  ) {
    return rejectRegistryBlob(index);
  }
  return settleWithinRegistryReadinessDeadline(
    readWorkshopBlobWithinLimit(
      index,
      REGISTRY_INDEX_MAX_CANONICAL_BYTES,
    ),
    signal,
  );
}

/**
 * Reads one independent, uncached Registry generation through both provider
 * credentials. No verified snapshot cache or anonymous public URL participates
 * in this readiness decision.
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
    const blobConfig = resolveWorkshopRuntimeBlobConfig(environment);
    const blobPort = options?.blob
      ?? createVercelRegistryReadinessBlobPort(blobConfig);
    const observedAtEpochMilliseconds = options?.observedAtEpochMilliseconds
      ?? Date.now();
    const publicKeys = readDymodPublicKeyRegistry(environment).data;
    if (
      blobConfig.environment !== publication.environment
      || blobPort.environment !== publication.environment
      || publicKeys.trustDomain !== publication.trustDomain
    ) {
      throw new TypeError('Workshop Registry readiness environment is invalid');
    }

    const descriptor = await readCurrentRegistryDescriptor(
      blobPort,
      controller.signal,
    );
    const expectedContentBaseUrl = `${publication.publicOrigin}/`;
    const trustedKey = publicKeys.keys[descriptor.signature.keyId];
    if (
      descriptor.trustDomain !== publication.trustDomain
      || descriptor.contentBaseUrl !== expectedContentBaseUrl
      || trustedKey === undefined
    ) {
      throw new TypeError('Workshop Registry readiness trust boundary is invalid');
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

    const indexBytes = await readAuthenticatedRegistryIndex(
      blobPort,
      descriptor,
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
  } finally {
    clearTimeout(timeout);
  }
}
