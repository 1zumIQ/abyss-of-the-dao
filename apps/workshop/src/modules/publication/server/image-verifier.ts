import 'server-only';

import { createHash } from 'node:crypto';

import sharp from 'sharp';

import {
  normalizedPrivateImageMetadataSchemaV1,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  type NormalizedPrivateImageMetadataV1,
} from '@/modules/assets/domain';

export { PublicationImageVerificationError } from './image-verifier-error';
import { PublicationImageVerificationError } from './image-verifier-error';
function fail(cause?: unknown): never {
  throw new PublicationImageVerificationError(
    cause === undefined ? undefined : { cause },
  );
}

/**
 * Re-decodes the exact frozen WebP without transcoding it. Hash checks alone
 * cannot prove that corrupt provider bytes remain a readable static image.
 */
export async function verifyNormalizedPublicationImage(
  bytes: Uint8Array,
  rawExpected: NormalizedPrivateImageMetadataV1,
): Promise<void> {
  // Publication ledgers and current image metadata carry presentation fields
  // in addition to this immutable binary identity. Project the verifier-owned
  // contract explicitly so strict boundary decoding cannot reject valid V2
  // metadata or accidentally make those presentation fields authoritative.
  const parsed = normalizedPrivateImageMetadataSchemaV1.safeParse({
    normalizerVersion: rawExpected.normalizerVersion,
    blobId: rawExpected.blobId,
    sha256: rawExpected.sha256,
    mimeType: rawExpected.mimeType,
    width: rawExpected.width,
    height: rawExpected.height,
    byteLength: rawExpected.byteLength,
  });
  if (!parsed.success) fail(parsed.error);
  const expected = parsed.data;
  if (
    bytes.byteLength !== expected.byteLength
    || createHash('sha256').update(bytes).digest('hex') !== expected.sha256
  ) {
    fail();
  }

  const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    const metadata = await sharp(source, {
      animated: true,
      failOn: 'warning',
      limitInputPixels: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE ** 2,
      sequentialRead: true,
    }).metadata();
    if (
      metadata.format !== 'webp'
      || (metadata.pages ?? 1) !== 1
      || metadata.width !== expected.width
      || metadata.height !== expected.height
      || metadata.orientation !== undefined
      || metadata.exif !== undefined
      || metadata.icc !== undefined
      || metadata.iptc !== undefined
      || metadata.xmp !== undefined
    ) {
      fail();
    }

    // A metadata header read is insufficient: force libvips to decode every
    // pixel so truncated or corrupt input cannot be copied into a release.
    const decoded = await sharp(source, {
      animated: false,
      failOn: 'warning',
      limitInputPixels: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE ** 2,
      sequentialRead: true,
    }).raw().toBuffer({ resolveWithObject: true });
    if (
      decoded.info.width !== expected.width
      || decoded.info.height !== expected.height
    ) {
      fail();
    }
  } catch (error) {
    if (error instanceof PublicationImageVerificationError) throw error;
    fail(error);
  }
}
