import 'server-only';

import { createHash } from 'node:crypto';

import sharp from 'sharp';

import {
  normalizedPrivateImageMetadataSchemaV2,
  WORKSHOP_ASSET_IMAGE_NORMALIZER_OPTIONS,
  WORKSHOP_ASSET_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_COVER_IMAGE_NORMALIZER_OPTIONS,
  WORKSHOP_COVER_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_IMAGE_LQIP_MAX_EDGE,
  WORKSHOP_IMAGE_LQIP_OPTIONS,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
  WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
  WorkshopImageError,
  workshopImageUploadPurposeSchema,
  workshopSourceImageMediaTypeSchema,
  type NormalizedPrivateImageMetadata,
  type WorkshopImageUploadPurpose,
  type WorkshopSourceImageMediaType,
} from '@/modules/assets/domain';

const SOURCE_DECODE_OPTIONS = Object.freeze({
  animated: true,
  // Reject truncated/corrupt inputs that libvips can otherwise decode with warnings.
  failOn: 'warning' as const,
  limitInputPixels: WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
  sequentialRead: true,
});

const SOURCE_FORMAT_MEDIA_TYPES = Object.freeze({
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
} satisfies Readonly<Record<string, WorkshopSourceImageMediaType>>);

export type NormalizeWorkshopImageInput = Readonly<{
  bytes: Uint8Array;
  declaredMediaType: WorkshopSourceImageMediaType;
  purpose: WorkshopImageUploadPurpose;
}>;

export type NormalizedWorkshopImage = Readonly<{
  bytes: Buffer;
  metadata: NormalizedPrivateImageMetadata;
}>;

function sourceDecodeError(error: unknown): WorkshopImageError {
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  if (message.includes('pixel limit')) {
    return new WorkshopImageError(
      'SOURCE_PIXEL_LIMIT_EXCEEDED',
      `Source image must not exceed ${WORKSHOP_SOURCE_IMAGE_MAX_PIXELS} pixels`,
      { cause: error },
    );
  }
  return new WorkshopImageError(
    'SOURCE_DECODE_FAILED',
    'Source image could not be fully decoded',
    { cause: error },
  );
}

function normalizationError(error: unknown): WorkshopImageError {
  return new WorkshopImageError(
    'NORMALIZATION_FAILED',
    'Source image could not be normalized to static WebP',
    { cause: error },
  );
}

function readSourceMediaType(format: string | undefined): WorkshopSourceImageMediaType {
  const mediaType = format === undefined
    ? undefined
    : SOURCE_FORMAT_MEDIA_TYPES[format as keyof typeof SOURCE_FORMAT_MEDIA_TYPES];
  if (mediaType === undefined) {
    throw new WorkshopImageError(
      'SOURCE_MEDIA_TYPE_UNSUPPORTED',
      'Source image must be JPEG, PNG, or static WebP',
    );
  }
  return mediaType;
}

function requireSourceDimensions(
  width: number | undefined,
  height: number | undefined,
): Readonly<{ width: number; height: number }> {
  if (
    width === undefined
    || height === undefined
    || !Number.isSafeInteger(width)
    || !Number.isSafeInteger(height)
    || width <= 0
    || height <= 0
  ) {
    throw new WorkshopImageError(
      'SOURCE_DIMENSIONS_INVALID',
      'Source image dimensions are invalid',
    );
  }

  if (width > WORKSHOP_SOURCE_IMAGE_MAX_EDGE || height > WORKSHOP_SOURCE_IMAGE_MAX_EDGE) {
    throw new WorkshopImageError(
      'SOURCE_EDGE_LIMIT_EXCEEDED',
      `Source image edges must not exceed ${WORKSHOP_SOURCE_IMAGE_MAX_EDGE} pixels`,
    );
  }

  if (width * height > WORKSHOP_SOURCE_IMAGE_MAX_PIXELS) {
    throw new WorkshopImageError(
      'SOURCE_PIXEL_LIMIT_EXCEEDED',
      `Source image must not exceed ${WORKSHOP_SOURCE_IMAGE_MAX_PIXELS} pixels`,
    );
  }

  return Object.freeze({ width, height });
}

export async function normalizeWorkshopImage(
  input: NormalizeWorkshopImageInput,
): Promise<NormalizedWorkshopImage> {
  const parsedMediaType = workshopSourceImageMediaTypeSchema.safeParse(input.declaredMediaType);
  if (!parsedMediaType.success) {
    throw new WorkshopImageError(
      'SOURCE_MEDIA_TYPE_UNSUPPORTED',
      'Declared source media type must be image/jpeg, image/png, or image/webp',
    );
  }
  const parsedPurpose = workshopImageUploadPurposeSchema.safeParse(input.purpose);
  if (!parsedPurpose.success) {
    throw new WorkshopImageError(
      'NORMALIZATION_FAILED',
      'Image normalization purpose is invalid',
    );
  }

  if (input.bytes.byteLength <= 0) {
    throw new WorkshopImageError('SOURCE_DECODE_FAILED', 'Source image is empty');
  }
  if (input.bytes.byteLength > WORKSHOP_RAW_IMAGE_MAX_BYTES) {
    throw new WorkshopImageError(
      'SOURCE_SIZE_EXCEEDED',
      `Source image must not exceed ${WORKSHOP_RAW_IMAGE_MAX_BYTES} bytes`,
    );
  }

  const sourceBytes = Buffer.from(
    input.bytes.buffer,
    input.bytes.byteOffset,
    input.bytes.byteLength,
  );

  let sourceMetadata: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
  try {
    sourceMetadata = await sharp(sourceBytes, SOURCE_DECODE_OPTIONS).metadata();
  } catch (error) {
    throw sourceDecodeError(error);
  }

  const sourceMediaType = readSourceMediaType(sourceMetadata.format);
  if (sourceMediaType !== parsedMediaType.data) {
    throw new WorkshopImageError(
      'SOURCE_MEDIA_TYPE_MISMATCH',
      'Declared source media type does not match the decoded image',
    );
  }

  if ((sourceMetadata.pages ?? 1) !== 1) {
    throw new WorkshopImageError(
      'SOURCE_ANIMATION_NOT_ALLOWED',
      'Animated images are not supported',
    );
  }
  requireSourceDimensions(sourceMetadata.width, sourceMetadata.height);

  let normalized: Awaited<ReturnType<ReturnType<typeof sharp>['toBuffer']>>;
  let lqip: Awaited<ReturnType<ReturnType<typeof sharp>['toBuffer']>>;
  try {
    // Sharp removes EXIF/XMP/ICC metadata by default. Do not add keepMetadata/withMetadata here.
    const oriented = sharp(sourceBytes, {
      ...SOURCE_DECODE_OPTIONS,
      animated: false,
    })
      .autoOrient();
    const normalizer = parsedPurpose.data === 'cover'
      ? WORKSHOP_COVER_IMAGE_NORMALIZER_OPTIONS
      : WORKSHOP_ASSET_IMAGE_NORMALIZER_OPTIONS;
    [normalized, lqip] = await Promise.all([
      oriented.clone()
        .resize(normalizer.resize)
        .webp(normalizer.webp)
        .toBuffer({ resolveWithObject: true }),
      oriented.clone()
        .resize(WORKSHOP_IMAGE_LQIP_OPTIONS.resize)
        .webp(WORKSHOP_IMAGE_LQIP_OPTIONS.webp)
        .toBuffer({ resolveWithObject: true }),
    ]);
  } catch (error) {
    throw normalizationError(error);
  }

  if (normalized.data.byteLength > WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES) {
    throw new WorkshopImageError(
      'NORMALIZED_SIZE_EXCEEDED',
      `Normalized image must not exceed ${WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES} bytes`,
    );
  }

  if (
    normalized.info.format !== 'webp'
    || normalized.info.width === undefined
    || normalized.info.height === undefined
  ) {
    throw new WorkshopImageError(
      'NORMALIZATION_FAILED',
      'Image normalization did not produce a valid static WebP',
    );
  }
  if (
    lqip.info.format !== 'webp'
    || lqip.info.width === undefined
    || lqip.info.height === undefined
    || lqip.info.width > WORKSHOP_IMAGE_LQIP_MAX_EDGE
    || lqip.info.height > WORKSHOP_IMAGE_LQIP_MAX_EDGE
  ) {
    throw new WorkshopImageError(
      'NORMALIZATION_FAILED',
      'Image normalization did not produce a valid WebP LQIP',
    );
  }

  const bytes = Buffer.from(normalized.data);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  let metadata: NormalizedPrivateImageMetadata;
  try {
    metadata = normalizedPrivateImageMetadataSchemaV2.parse({
      normalizerVersion: parsedPurpose.data === 'cover'
        ? WORKSHOP_COVER_IMAGE_NORMALIZER_VERSION
        : WORKSHOP_ASSET_IMAGE_NORMALIZER_VERSION,
      blobId: `sha256:${sha256}`,
      sha256,
      mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      width: normalized.info.width,
      height: normalized.info.height,
      byteLength: bytes.byteLength,
      blurDataURL: `data:image/webp;base64,${lqip.data.toString('base64')}`,
    });
  } catch (error) {
    throw normalizationError(error);
  }

  return Object.freeze({ bytes, metadata: Object.freeze(metadata) });
}
