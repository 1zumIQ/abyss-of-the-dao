import { z } from 'zod';

/**
 * The normalized Workshop image: one static WebP within these caps, with a
 * bounded WebP placeholder, stored as the Blob its SHA-256 names. Signed
 * `.dymod` Manifest blobs, ReleaseDocument assets, Registry thumbnails and the
 * upload protocol (`@daoyuan/domain/assets`) all derive their image fields
 * from this module.
 */
export const WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE = 'image/webp' as const;
export const WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE = 4_096;
export const WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
export const WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH = 2_048;

export const workshopNormalizedImageMediaTypeSchema = z.literal(
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
);
/** The width or height of a normalized image. */
export const workshopNormalizedImageEdgeSchema = z.number()
  .int()
  .positive()
  .max(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE);
export const workshopNormalizedImageByteLengthSchema = z.number()
  .int()
  .positive()
  .max(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES);
export const workshopImageBlurDataUrlSchema = z.string()
  .max(WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH)
  .regex(
    /^data:image\/webp;base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u,
    'Image blurDataURL must be a Base64-encoded WebP data URL',
  );

/** A normalized image Blob is addressed by its content hash. */
export function isNormalizedImageBlobId(
  image: Readonly<{ blobId: string; sha256: string }>,
): boolean {
  return image.blobId === `sha256:${image.sha256}`;
}

export function refineNormalizedImageBlobId(
  image: Readonly<{ blobId: string; sha256: string }>,
  context: z.RefinementCtx,
): void {
  if (!isNormalizedImageBlobId(image)) {
    context.addIssue({
      code: 'custom',
      path: ['blobId'],
      message: 'blobId must be derived from the normalized image SHA-256',
    });
  }
}
