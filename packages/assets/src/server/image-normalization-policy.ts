import 'server-only';

import {
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
  WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
  WorkshopImageError,
  detectWorkshopSourceImageMediaType,
  workshopSourceImageMediaTypeSchema,
  type WorkshopSourceImageMediaType,
} from '@daoyuan/domain/assets';
import type { NormalizeWorkshopImageInput } from './image-normalizer-contract';

export const WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS = 45_000;

export function readWorkshopImageSignature(bytes: Uint8Array): WorkshopSourceImageMediaType {
  const detected = detectWorkshopSourceImageMediaType(bytes);
  if (detected !== null) return detected;
  throw new WorkshopImageError(
    'SOURCE_DECODE_FAILED',
    'Source image signature must be JPEG, PNG, or WebP',
  );
}

/** Shared admission before either provider attempts to decode untrusted bytes. */
export function requireWorkshopImageInput(input: NormalizeWorkshopImageInput): WorkshopSourceImageMediaType {
  const mediaType = workshopSourceImageMediaTypeSchema.safeParse(input.declaredMediaType);
  if (!mediaType.success) {
    throw new WorkshopImageError(
      'SOURCE_MEDIA_TYPE_UNSUPPORTED',
      'Declared source media type must be image/jpeg, image/png, or image/webp',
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
  const detected = readWorkshopImageSignature(input.bytes);
  if (detected !== mediaType.data) {
    // Both values come from the three-member allowlist, so the log stays bounded.
    throw new WorkshopImageError(
      'SOURCE_MEDIA_TYPE_MISMATCH',
      `Declared source media type ${mediaType.data} does not match the ${detected} image signature`,
    );
  }
  return mediaType.data;
}

export function requireWorkshopImageDimensions(
  width: number | undefined,
  height: number | undefined,
): void {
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
}

export function requireWorkshopImageComputeTimeout(
  timeoutMs = WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS,
): number {
  if (
    !Number.isSafeInteger(timeoutMs)
    || timeoutMs <= 0
    || timeoutMs > WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS
  ) {
    throw new RangeError(
      `Image normalization compute timeout must be between 1 and ${
        WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS
      }`,
    );
  }
  return timeoutMs;
}
