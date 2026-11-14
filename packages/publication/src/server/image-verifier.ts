import 'server-only';

import { createHash } from 'node:crypto';

import sharp from 'sharp';

import {
  assertWorkshopWebpContainer,
  normalizedPrivateImageMetadataSchemaV1,
  WORKSHOP_IMAGE_LQIP_MAX_EDGE,
  type NormalizedPrivateImageMetadataV1,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
} from '@daoyuan/domain/normalized-image';
import type { PublicationImageVerificationSite } from './image-verifier-error';

export { PublicationImageVerificationError } from './image-verifier-error';
import { PublicationImageVerificationError } from './image-verifier-error';
const WEBP_DATA_URL_PREFIX = 'data:image/webp;base64,';
const LQIP_MAX_BYTES = Math.floor(
  (WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH - WEBP_DATA_URL_PREFIX.length) * 3 / 4,
);

function fail(cause?: unknown): never {
  throw new PublicationImageVerificationError(
    cause === undefined ? undefined : { cause },
  );
}

async function fullyDecodeStaticWebp(
  source: Buffer,
  maxEdge: number,
): Promise<Readonly<{ width: number; height: number }>> {
  const metadata = await sharp(source, {
    animated: true,
    failOn: 'warning',
    limitInputPixels: maxEdge ** 2,
    sequentialRead: true,
  }).metadata();
  if (
    metadata.format !== 'webp'
    || (metadata.pages ?? 1) !== 1
    || metadata.width === undefined
    || metadata.height === undefined
    || metadata.width > maxEdge
    || metadata.height > maxEdge
    || metadata.orientation !== undefined
    || metadata.exif !== undefined
    || metadata.icc !== undefined
    || metadata.iptc !== undefined
    || metadata.xmp !== undefined
  ) {
    fail();
  }

  const decoded = await sharp(source, {
    animated: false,
    failOn: 'warning',
    limitInputPixels: maxEdge ** 2,
    sequentialRead: true,
  }).raw().toBuffer({ resolveWithObject: true });
  if (
    decoded.info.width !== metadata.width
    || decoded.info.height !== metadata.height
  ) {
    fail();
  }
  return Object.freeze({ width: metadata.width, height: metadata.height });
}

/**
 * Re-decodes the exact frozen WebP without transcoding it. Hash checks alone
 * cannot prove that corrupt provider bytes remain a readable static image.
 */
export async function verifyNormalizedPublicationImage(
  bytes: Uint8Array,
  rawExpected: NormalizedPrivateImageMetadataV1,
  _site: PublicationImageVerificationSite = 'source',
): Promise<void> {
  const parsed = normalizedPrivateImageMetadataSchemaV1.safeParse(rawExpected);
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
    const metadata = await fullyDecodeStaticWebp(
      source,
      WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
    );
    assertWorkshopWebpContainer(source, { lossless: true });
    if (
      metadata.width !== expected.width
      || metadata.height !== expected.height
    ) {
      fail();
    }

    const lqip = Buffer.from(
      expected.blurDataURL.slice(WEBP_DATA_URL_PREFIX.length),
      'base64',
    );
    if (lqip.byteLength <= 0 || lqip.byteLength > LQIP_MAX_BYTES) {
      fail();
    }
    assertWorkshopWebpContainer(lqip, { lossless: false });
    await fullyDecodeStaticWebp(lqip, WORKSHOP_IMAGE_LQIP_MAX_EDGE);
  } catch (error) {
    if (error instanceof PublicationImageVerificationError) throw error;
    fail(error);
  }
}
