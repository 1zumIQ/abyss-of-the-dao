import 'server-only';

import {
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
  WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
  WorkshopImageError,
  workshopSourceImageMediaTypeSchema,
  type WorkshopSourceImageMediaType,
} from '@daoyuan/domain/assets';
import type { NormalizeWorkshopImageInput } from './image-normalizer-contract';

export const WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS = 45_000;

export function readWorkshopImageSignature(bytes: Uint8Array): WorkshopSourceImageMediaType {
  if (
    bytes.byteLength >= 3
    && bytes[0] === 0xff
    && bytes[1] === 0xd8
    && bytes[2] === 0xff
  ) return 'image/jpeg';
  if (
    bytes.byteLength >= 8
    && bytes[0] === 0x89
    && bytes[1] === 0x50
    && bytes[2] === 0x4e
    && bytes[3] === 0x47
    && bytes[4] === 0x0d
    && bytes[5] === 0x0a
    && bytes[6] === 0x1a
    && bytes[7] === 0x0a
  ) return 'image/png';
  if (
    bytes.byteLength >= 12
    && bytes[0] === 0x52
    && bytes[1] === 0x49
    && bytes[2] === 0x46
    && bytes[3] === 0x46
    && bytes[8] === 0x57
    && bytes[9] === 0x45
    && bytes[10] === 0x42
    && bytes[11] === 0x50
  ) return 'image/webp';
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
  if (readWorkshopImageSignature(input.bytes) !== mediaType.data) {
    throw new WorkshopImageError(
      'SOURCE_MEDIA_TYPE_MISMATCH',
      'Declared source media type does not match the image signature',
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
