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
  type WorkshopRegistryHistoryAdoptionEnvironment,
  type WorkshopRegistryHistoryAdoptionSourcePort,
} from '@/modules/registry/server/history-adoption';

const pointerEtagSchema = publicationEtagSchema.max(512);
const immutableCacheControl = 'public, max-age=31536000';

function fail(cause?: unknown): never {
  throw new WorkshopRegistryHistoryAdoptionError(
    'REGISTRY_HISTORY_SOURCE_INVALID',
    cause === undefined ? undefined : { cause },
  );
}

async function rejectBlob(blob: WorkshopBlobRead): Promise<never> {
  try {
    await blob.stream.cancel();
  } catch {
    // The stable adoption error remains authoritative.
  }
  return fail();
}

function rawEd25519PublicKey(key: KeyObject): Uint8Array {
  try {
    const exported = key.export({ format: 'jwk' });
    const value = exported.x;
    if (typeof value !== 'string') return fail();
    const bytes = Buffer.from(value, 'base64url');
    if (
      bytes.byteLength !== 32
      || bytes.toString('base64url') !== value
    ) {
      return fail();
    }
    return Uint8Array.from(bytes);
  } catch (error) {
    return fail(error);
  }
}

function safeDate(input: unknown): Date {
  const parsed = z.date().safeParse(input);
  if (!parsed.success || !Number.isFinite(parsed.data.getTime())) return fail();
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
    return fail();
  }

  return Object.freeze({
    async readAuthenticatedEmptyCurrent() {
      try {
        const current = await options.blob.readCurrentPointerFresh({
          bodyTimeoutMs: 30_000,
          signal: options.signal,
        });
        if (current === null) return fail();
        if (
          current.metadata.pathname !== buildRegistryCurrentBlobPathname()
          || current.metadata.contentType !== 'application/json'
          || !pointerEtagSchema.safeParse(current.metadata.etag).success
        ) {
          return rejectBlob(current);
        }
        const currentUploadedAt = safeDate(current.metadata.uploadedAt);
        const descriptorBytes = await readWorkshopBlobWithinLimit(
          current,
          REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
        );
        const verifiedDescriptor =
          await decodeRegistrySnapshotDescriptorCanonicalBytesV1(
            descriptorBytes,
          );
        const descriptor = verifiedDescriptor.wire;
        const publicKey = options.trustedPublicKeys.getPublicKey(
          descriptor.signature.keyId,
        );
        if (
          descriptor.trustDomain !== options.environment
          || descriptor.contentBaseUrl !== `${publicOrigin}/`
          || publicKey === undefined
        ) {
          return fail();
        }
        await verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(
          descriptor,
          {
            trustDomain: options.environment,
            keyId: descriptor.signature.keyId,
            rawPublicKey: rawEd25519PublicKey(publicKey),
          },
        );

        const indexPathname = descriptor.indexPath as ServerOwnedBlobPathname;
        const indexBlob = await options.blob.readPublicIndexFresh(
          indexPathname,
          {
            bodyTimeoutMs: 30_000,
            signal: options.signal,
          },
        );
        if (indexBlob === null) return fail();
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
          return rejectBlob(indexBlob);
        }
        const indexUploadedAt = safeDate(indexBlob.metadata.uploadedAt);
        const indexBytes = await readWorkshopBlobWithinLimit(
          indexBlob,
          REGISTRY_INDEX_MAX_CANONICAL_BYTES,
        );
        const verifiedIndex = await verifyRegistryIndexBytesAgainstDescriptorV1(
          descriptor,
          indexBytes,
        );
        if (verifiedIndex.current.packages.length !== 0) return fail();
        const descriptorCreatedAt = new Date(descriptor.createdAt);
        if (
          descriptorCreatedAt.getTime() > currentUploadedAt.getTime()
          || indexUploadedAt.getTime() > currentUploadedAt.getTime()
        ) {
          return fail();
        }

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
          idempotencyKey:
            `registry-history-adoption:${verifiedDescriptor.identity.sha256}`,
          sourceEnvelope,
          sourceHash,
        } satisfies WorkshopRegistryHistoryAdoptionCandidate);
      } catch (error) {
        if (error instanceof WorkshopRegistryHistoryAdoptionError) throw error;
        return fail(error);
      }
    },
  });
}
