import 'server-only';

import { Buffer } from 'node:buffer';
import { createHash, type KeyObject } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import type {
  DymodTrustedPublicKeyRegistry,
} from '@/modules/dymod/server/signing-config';
import {
  publicationDownloadUrlMatchesObjectUrl,
  publicationEtagSchema,
  publicationObjectUrlSchema,
  publicationPublicOriginSchema,
} from '@/modules/publication/domain/shared';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  OPENING_DIRECTORY_MAX_CANONICAL_BYTES,
  verifyOpeningDirectoryCanonicalBytes,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  registrySnapshotPublicationSourceCodec,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
} from '@/modules/registry/domain';
import {
  buildRegistryCurrentBlobPathname,
  readWorkshopBlobWithinLimit,
  type ServerOwnedBlobPathname,
  type WorkshopBlobRead,
  type WorkshopRegistryReadinessBlobPort,
} from '@/platform/blob';

import {
  WorkshopRegistryHistoryAdoptionError,
  type WorkshopRegistryHistoryAdoptionCandidate,
  type WorkshopRegistryHistoryAdoptionObject,
  type WorkshopRegistryHistoryAdoptionEnvironment,
  type WorkshopRegistryHistoryAdoptionOperatorStage,
  type WorkshopRegistryHistoryAdoptionSourcePort,
} from '@/modules/registry/server/history-adoption';

const pointerEtagSchema = publicationEtagSchema.max(512);
const immutableCacheControl = 'public, max-age=31536000';

function fail(
  operatorStage: WorkshopRegistryHistoryAdoptionOperatorStage,
  cause?: unknown,
): never {
  throw new WorkshopRegistryHistoryAdoptionError(
    'REGISTRY_HISTORY_SOURCE_INVALID',
    cause === undefined
      ? { operatorStage }
      : { cause, operatorStage },
  );
}

async function rejectBlob(
  blob: WorkshopBlobRead,
  operatorStage: WorkshopRegistryHistoryAdoptionOperatorStage,
): Promise<never> {
  try {
    await blob.stream.cancel();
  } catch {
    // The stable adoption error remains authoritative.
  }
  return fail(operatorStage);
}

function rawEd25519PublicKey(
  key: KeyObject,
  operatorStage: WorkshopRegistryHistoryAdoptionOperatorStage,
): Uint8Array {
  try {
    const exported = key.export({ format: 'jwk' });
    const value = exported.x;
    if (typeof value !== 'string') return fail(operatorStage);
    const bytes = Buffer.from(value, 'base64url');
    if (
      bytes.byteLength !== 32
      || bytes.toString('base64url') !== value
    ) {
      return fail(operatorStage);
    }
    return Uint8Array.from(bytes);
  } catch (error) {
    return fail(operatorStage, error);
  }
}

function safeDate(
  input: unknown,
  operatorStage: WorkshopRegistryHistoryAdoptionOperatorStage,
): Date {
  const parsed = z.date().safeParse(input);
  if (!parsed.success || !Number.isFinite(parsed.data.getTime())) {
    return fail(operatorStage);
  }
  return new Date(parsed.data);
}

export type WorkshopRegistryHistoryAdoptionSourceOptions = Readonly<{
  environment: WorkshopRegistryHistoryAdoptionEnvironment;
  publicOrigin: string;
  blob: WorkshopRegistryReadinessBlobPort;
  trustedPublicKeys: DymodTrustedPublicKeyRegistry;
  signal?: AbortSignal;
}>;

/**
 * Operator-only adapter that reads the private mutable pointer and public Index
 * through their authenticated provider stores. Descriptor expiry is not an
 * adoption gate: recovery must be able to restore an authentic expired head so
 * the normal maintenance path can renew it.
 */
export function createWorkshopRegistryHistoryAdoptionSource(
  options: WorkshopRegistryHistoryAdoptionSourceOptions,
): WorkshopRegistryHistoryAdoptionSourcePort {
  const publicOrigin = publicationPublicOriginSchema.parse(options.publicOrigin);
  if (
    options.blob.environment !== options.environment
    || options.trustedPublicKeys.trustDomain !== options.environment
  ) {
    return fail('environment');
  }

  return Object.freeze({
    async readAuthenticatedEmptyCurrent() {
      let operatorStage: WorkshopRegistryHistoryAdoptionOperatorStage =
        'current-read';
      try {
        const current = await options.blob.readCurrentPointerFresh({
          bodyTimeoutMs: 30_000,
          signal: options.signal,
        });
        if (current === null) return fail(operatorStage);
        operatorStage = 'current-metadata';
        if (
          current.metadata.pathname !== buildRegistryCurrentBlobPathname()
          || current.metadata.contentType !== 'application/json'
          || !pointerEtagSchema.safeParse(current.metadata.etag).success
        ) {
          return rejectBlob(current, operatorStage);
        }
        const currentUploadedAt = safeDate(
          current.metadata.uploadedAt,
          operatorStage,
        );
        operatorStage = 'current-body';
        const descriptorBytes = await readWorkshopBlobWithinLimit(
          current,
          REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
        );
        operatorStage = 'descriptor';
        const verifiedDescriptor =
          await decodeRegistrySnapshotDescriptorCanonicalBytesV1(
            descriptorBytes,
          );
        const descriptor = verifiedDescriptor.wire;
        const publicKey = options.trustedPublicKeys.getPublicKey(
          descriptor.signature.keyId,
        );
        operatorStage = 'descriptor-trust';
        if (
          descriptor.trustDomain !== options.environment
          || descriptor.contentBaseUrl !== `${publicOrigin}/`
          || publicKey === undefined
        ) {
          return fail(operatorStage);
        }
        operatorStage = 'descriptor-signature';
        await verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(
          descriptor,
          {
            trustDomain: options.environment,
            keyId: descriptor.signature.keyId,
            rawPublicKey: rawEd25519PublicKey(publicKey, operatorStage),
          },
        );

        const indexPathname = descriptor.indexPath as ServerOwnedBlobPathname;
        operatorStage = 'index-read';
        const indexBlob = await options.blob.readPublicIndexFresh(
          indexPathname,
          {
            bodyTimeoutMs: 30_000,
            signal: options.signal,
          },
        );
        if (indexBlob === null) return fail(operatorStage);
        operatorStage = 'index-metadata';
        const expectedUrl = publicationObjectUrlSchema.parse(
          `${publicOrigin}/${descriptor.indexPath}`,
        );
        if (
          indexBlob.metadata.pathname !== descriptor.indexPath
          || indexBlob.metadata.contentType !== 'application/json'
          || indexBlob.metadata.cacheControl !== immutableCacheControl
          || indexBlob.metadata.size !== descriptor.indexByteLength
          || indexBlob.metadata.url !== expectedUrl
          || !pointerEtagSchema.safeParse(indexBlob.metadata.etag).success
          || !publicationDownloadUrlMatchesObjectUrl(
            expectedUrl,
            indexBlob.metadata.downloadUrl,
          )
        ) {
          return rejectBlob(indexBlob, operatorStage);
        }
        const indexUploadedAt = safeDate(
          indexBlob.metadata.uploadedAt,
          operatorStage,
        );
        operatorStage = 'index-body';
        const indexBytes = await readWorkshopBlobWithinLimit(
          indexBlob,
          REGISTRY_INDEX_MAX_CANONICAL_BYTES,
        );
        operatorStage = 'index-integrity';
        const verifiedIndex = await verifyRegistryIndexBytesAgainstDescriptorV1(
          descriptor,
          indexBytes,
        );
        operatorStage = 'index-empty';
        if (verifiedIndex.current.packages.length !== 0) {
          return fail(operatorStage);
        }
        let openingDirectory: WorkshopRegistryHistoryAdoptionObject | null = null;
        const directoryLocator = verifiedIndex.current.openingDirectory;
        if (directoryLocator !== null) {
          operatorStage = 'opening-directory-read';
          // The existing provider primitive reads authenticated public objects without cache.
          const directoryBlob = await options.blob.readPublicIndexFresh(
            directoryLocator.pathname as ServerOwnedBlobPathname,
            {bodyTimeoutMs: 30_000, signal: options.signal},
          );
          if (directoryBlob === null) return fail(operatorStage);
          operatorStage = 'opening-directory-metadata';
          const expectedDirectoryUrl = publicationObjectUrlSchema.parse(`${publicOrigin}/${directoryLocator.pathname}`);
          if (directoryBlob.metadata.pathname !== directoryLocator.pathname
            || directoryBlob.metadata.contentType !== 'application/json'
            || directoryBlob.metadata.cacheControl !== immutableCacheControl
            || directoryBlob.metadata.size !== directoryLocator.byteLength
            || directoryBlob.metadata.url !== expectedDirectoryUrl
            || !pointerEtagSchema.safeParse(directoryBlob.metadata.etag).success
            || !publicationDownloadUrlMatchesObjectUrl(expectedDirectoryUrl, directoryBlob.metadata.downloadUrl)) {
            return rejectBlob(directoryBlob, operatorStage);
          }
          const uploadedAt = safeDate(directoryBlob.metadata.uploadedAt, operatorStage);
          operatorStage = 'opening-directory-integrity';
          const directoryBytes = await readWorkshopBlobWithinLimit(directoryBlob, OPENING_DIRECTORY_MAX_CANONICAL_BYTES);
          const verifiedDirectory = await verifyOpeningDirectoryCanonicalBytes(directoryBytes, directoryLocator);
          operatorStage = 'opening-directory-empty';
          if (verifiedDirectory.wire.data.sources.length !== 0 || verifiedDirectory.wire.data.presets.length !== 0
            || Object.keys(verifiedDirectory.wire.data.atoms).length !== 0) return fail(operatorStage);
          openingDirectory = Object.freeze({
            pathname: directoryLocator.pathname, sha256: verifiedDirectory.identity.sha256,
            byteLength: verifiedDirectory.identity.byteLength, canonicalJson: verifiedDirectory.identity.canonicalJson,
            url: directoryBlob.metadata.url, etag: directoryBlob.metadata.etag, uploadedAt,
          });
        }
        operatorStage = 'chronology';
        const descriptorCreatedAt = new Date(descriptor.createdAt);
        if (
          descriptorCreatedAt.getTime() > currentUploadedAt.getTime()
          || indexUploadedAt.getTime() > currentUploadedAt.getTime()
          || (openingDirectory !== null && openingDirectory.uploadedAt.getTime() > currentUploadedAt.getTime())
        ) {
          return fail(operatorStage);
        }

        operatorStage = 'source-envelope';
        const sourceEnvelope = registrySnapshotPublicationSourceCodec.encode({
          kind: 'snapshot_renewal',
          indexIdentity: {
            sha256: verifiedIndex.identity.sha256,
            byteLength: verifiedIndex.identity.byteLength,
          },
        });
        const sourceHash = createHash('sha256')
          .update(requireCanonicalJson(sourceEnvelope))
          .digest('hex');
        return Object.freeze({
          environment: options.environment,
          trustDomain: options.environment,
          descriptor,
          descriptorCanonicalJson:
            verifiedDescriptor.identity.canonicalJson,
          descriptorHash: verifiedDescriptor.identity.sha256,
          currentEtag: current.metadata.etag,
          currentUploadedAt,
          index: Object.freeze({
            pathname: descriptor.indexPath,
            sha256: verifiedIndex.identity.sha256,
            byteLength: verifiedIndex.identity.byteLength,
            canonicalJson: verifiedIndex.identity.canonicalJson,
            url: indexBlob.metadata.url,
            etag: indexBlob.metadata.etag,
            uploadedAt: indexUploadedAt,
          }),
          openingDirectory,
          idempotencyKey:
            `registry-history-adoption:${verifiedDescriptor.identity.sha256}`,
          sourceEnvelope,
          sourceHash,
        } satisfies WorkshopRegistryHistoryAdoptionCandidate);
      } catch (error) {
        if (error instanceof WorkshopRegistryHistoryAdoptionError) throw error;
        return fail(operatorStage, error);
      }
    },
  });
}
