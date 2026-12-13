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
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { PublicationImageVerificationError } from './image-verifier-error';

const WEBP_DATA_URL_PREFIX = 'data:image/webp;base64,';
const LQIP_MAX_BYTES = Math.floor(
  (WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH - WEBP_DATA_URL_PREFIX.length) * 3 / 4,
);

function verificationError(cause?: unknown): PublicationImageVerificationError {
  return new PublicationImageVerificationError(
    cause === undefined ? undefined : { cause },
  );
}

const fullyDecodeStaticWebp = Effect.fn('publication.fully-decode-static-webp')(function* (
  source: Buffer,
  maxEdge: number,
): Effect.fn.Return<Readonly<{ width: number; height: number }>, unknown> {
  const metadata = yield* awaitPort(sharp(source, {
    animated: true,
    failOn: 'warning',
    limitInputPixels: maxEdge ** 2,
    sequentialRead: true,
  }).metadata());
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
    return yield* Effect.fail(verificationError());
  }

  const decoded = yield* awaitPort(sharp(source, {
    animated: false,
    failOn: 'warning',
    limitInputPixels: maxEdge ** 2,
    sequentialRead: true,
  }).raw().toBuffer({ resolveWithObject: true }));
  if (
    decoded.info.width !== metadata.width
    || decoded.info.height !== metadata.height
  ) {
    return yield* Effect.fail(verificationError());
  }
  return Object.freeze({ width: metadata.width, height: metadata.height });
});

/**
 * Re-decodes the exact frozen WebP without transcoding it. Hash checks alone
 * cannot prove that corrupt provider bytes remain a readable static image.
 */
export const verifyNormalizedPublicationImage = Effect.fn('publication.verify-normalized-publication-image')(function* (
  bytes: Uint8Array,
  rawExpected: NormalizedPrivateImageMetadataV1,
): Effect.fn.Return<void, unknown> {
  const parsed = normalizedPrivateImageMetadataSchemaV1.safeParse(rawExpected);
  if (!parsed.success) return yield* Effect.fail(verificationError(parsed.error));
  const expected = parsed.data;
  if (
    bytes.byteLength !== expected.byteLength
    || createHash('sha256').update(bytes).digest('hex') !== expected.sha256
  ) {
    return yield* Effect.fail(verificationError());
  }

  const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  yield* Effect.gen(function* () {
    const metadata = yield* fullyDecodeStaticWebp(
      source,
      WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
    );
    assertWorkshopWebpContainer(source, { lossless: true });
    if (
      metadata.width !== expected.width
      || metadata.height !== expected.height
    ) {
      return yield* Effect.fail(verificationError());
    }

    const lqip = Buffer.from(
      expected.blurDataURL.slice(WEBP_DATA_URL_PREFIX.length),
      'base64',
    );
    if (lqip.byteLength <= 0 || lqip.byteLength > LQIP_MAX_BYTES) {
      return yield* Effect.fail(verificationError());
    }
    assertWorkshopWebpContainer(lqip, { lossless: false });
    yield* fullyDecodeStaticWebp(lqip, WORKSHOP_IMAGE_LQIP_MAX_EDGE);
  }).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.mapError((error) => error instanceof PublicationImageVerificationError ? error : verificationError(error)),
  );
});
