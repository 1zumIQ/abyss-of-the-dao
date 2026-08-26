import 'server-only';

import { Buffer } from 'node:buffer';

import { env } from 'cloudflare:workers';

import {
  normalizedPrivateImageMetadataSchemaV1,
  WORKSHOP_IMAGE_NORMALIZATION_PROFILE,
  WORKSHOP_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_IMAGE_LQIP_MAX_EDGE,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
  WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
  WorkshopImageError,
  workshopSourceImageMediaTypeSchema,
} from '@/modules/assets/domain';
import {
  type NormalizedWorkshopImage,
  type NormalizeWorkshopImageInput,
  type NormalizeWorkshopImageOptions,
} from '@/modules/assets/server/image-normalizer-contract';
import {
  WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS,
} from '@/modules/assets/server/image-normalization-policy';

import {
  CLOUDFLARE_LOSSLESS_WEBP_QUALITY,
  LQIP_MAX_BYTES,
  WEBP_DATA_URL_PREFIX,
  imageStream,
  inspectNormalizedWebp,
  inspectWebpChunks,
  isAnimatedPng,
  requireRasterInfo,
  signatureMediaType,
  sha256,
  verifyProviderDecode,
  boundedBytes,
} from './image-primitives';

function checkDimensions(width: number, height: number): void {
  if (
    !Number.isSafeInteger(width)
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

type ImageDimensions = Readonly<{ width: number; height: number }>;

function isBoundedScaleDownProjection(
  source: ImageDimensions,
  actual: ImageDimensions,
  maximumEdge: number,
): boolean {
  const scale = Math.min(1, maximumEdge / Math.max(source.width, source.height));
  const expectedWidth = source.width * scale;
  const expectedHeight = source.height * scale;
  const roundingTolerance = scale < 1 ? 1 : 0;

  return actual.width <= source.width
    && actual.height <= source.height
    && actual.width <= maximumEdge
    && actual.height <= maximumEdge
    && Math.abs(actual.width - expectedWidth) <= roundingTolerance
    && Math.abs(actual.height - expectedHeight) <= roundingTolerance;
}

function requireBoundedScaleDownProjection(
  source: ImageDimensions,
  actual: ImageDimensions,
  maximumEdge: number,
  allowOrientationTranspose = false,
): void {
  if (
    isBoundedScaleDownProjection(source, actual, maximumEdge)
    || (
      allowOrientationTranspose
      && isBoundedScaleDownProjection({
        width: source.height,
        height: source.width,
      }, actual, maximumEdge)
    )
  ) return;

  throw new WorkshopImageError(
    'NORMALIZATION_FAILED',
    'Image provider did not preserve the complete source frame',
  );
}

function requireBudget(options: NormalizeWorkshopImageOptions): Readonly<{
  deadlineAt: number;
  signal?: AbortSignal;
}> {
  const timeoutMs = options.timeoutMs
    ?? WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS;
  if (
    !Number.isSafeInteger(timeoutMs)
    || timeoutMs <= 0
    || timeoutMs > WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS
  ) {
    throw new RangeError('Image normalization compute timeout is invalid');
  }
  options.signal?.throwIfAborted();
  return Object.freeze({
    deadlineAt: Date.now() + timeoutMs,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });
}

function assertBudget(budget: Readonly<{
  deadlineAt: number;
  signal?: AbortSignal;
}>): void {
  budget.signal?.throwIfAborted();
  if (Date.now() > budget.deadlineAt) {
    throw new WorkshopImageError(
      'NORMALIZATION_FAILED',
      'Source image normalization exceeded its compute deadline',
    );
  }
}

async function transform(
  bytes: Uint8Array,
  width: number,
  height: number,
  quality: number,
  maximumSize: number,
): Promise<Uint8Array> {
  const output = await env.IMAGES
    .input(imageStream(bytes))
    .transform({ width, height, fit: 'scale-down' })
    .output({
      format: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      quality,
      anim: WORKSHOP_IMAGE_NORMALIZATION_PROFILE.output.animated,
    });
  if (output.contentType() !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE) {
    throw new WorkshopImageError(
      'NORMALIZATION_FAILED',
      'Image provider returned an unexpected media type',
    );
  }
  return boundedBytes(output.image(), maximumSize);
}

export async function normalizeWorkshopImage(
  input: NormalizeWorkshopImageInput,
  options: NormalizeWorkshopImageOptions = {},
): Promise<NormalizedWorkshopImage> {
  const mediaType = workshopSourceImageMediaTypeSchema.safeParse(
    input.declaredMediaType,
  );
  if (!mediaType.success) {
    throw new WorkshopImageError(
      'SOURCE_MEDIA_TYPE_UNSUPPORTED',
      'Image normalization input is invalid',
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
  const signature = signatureMediaType(input.bytes);
  if (signature !== mediaType.data) {
    throw new WorkshopImageError(
      'SOURCE_MEDIA_TYPE_MISMATCH',
      'Declared source media type does not match the image signature',
    );
  }
  if (
    (signature === 'image/png' && isAnimatedPng(input.bytes))
    || (
      signature === 'image/webp'
      && inspectWebpChunks(input.bytes).animated
    )
  ) {
    throw new WorkshopImageError(
      'SOURCE_ANIMATION_NOT_ALLOWED',
      'Animated images are not supported',
    );
  }

  const budget = requireBudget(options);
  let sourceInfo: ReturnType<typeof requireRasterInfo>;
  try {
    sourceInfo = requireRasterInfo(
      await env.IMAGES.info(imageStream(input.bytes)),
    );
    if (sourceInfo.format !== signature) {
      throw new WorkshopImageError(
        'SOURCE_MEDIA_TYPE_MISMATCH',
        'Decoded source media type does not match the image signature',
      );
    }
  } catch (error) {
    if (error instanceof WorkshopImageError) throw error;
    throw new WorkshopImageError(
      'SOURCE_DECODE_FAILED',
      'Source image could not be decoded',
      { cause: error },
    );
  }
  assertBudget(budget);
  checkDimensions(sourceInfo.width, sourceInfo.height);

  let normalized: Uint8Array;
  try {
    normalized = await transform(
      input.bytes,
      WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
      WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
      CLOUDFLARE_LOSSLESS_WEBP_QUALITY,
      WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
    );
  } catch (error) {
    if (error instanceof WorkshopImageError) throw error;
    throw new WorkshopImageError(
      'NORMALIZATION_FAILED',
      'Source image could not be normalized to static WebP',
      { cause: error },
    );
  }
  assertBudget(budget);

  const normalizedInfo = inspectNormalizedWebp(normalized, { lossless: true });
  requireBoundedScaleDownProjection(
    sourceInfo,
    normalizedInfo,
    WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
    true,
  );
  const [lqip, digest] = await Promise.all([
    transform(
      normalized,
      WORKSHOP_IMAGE_LQIP_MAX_EDGE,
      WORKSHOP_IMAGE_LQIP_MAX_EDGE,
      70,
      LQIP_MAX_BYTES,
    ),
    sha256(normalized),
  ]);
  assertBudget(budget);
  const lqipInfo = inspectNormalizedWebp(lqip, { lossless: false });
  requireBoundedScaleDownProjection(
    normalizedInfo,
    lqipInfo,
    WORKSHOP_IMAGE_LQIP_MAX_EDGE,
  );
  if (
    lqipInfo.width > WORKSHOP_IMAGE_NORMALIZATION_PROFILE.lqip.maxEdge
    || lqipInfo.height > WORKSHOP_IMAGE_NORMALIZATION_PROFILE.lqip.maxEdge
  ) {
    throw new WorkshopImageError(
      'NORMALIZATION_FAILED',
      'Normalized image LQIP dimensions are invalid',
    );
  }
  try {
    await Promise.all([
      verifyProviderDecode(
        normalized,
        normalizedInfo,
        WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      ),
      verifyProviderDecode(lqip, lqipInfo, LQIP_MAX_BYTES),
    ]);
  } catch (error) {
    throw new WorkshopImageError(
      'NORMALIZATION_FAILED',
      'Image provider returned undecodable normalized bytes',
      { cause: error },
    );
  }
  assertBudget(budget);

  const metadata = normalizedPrivateImageMetadataSchemaV1.parse({
    normalizerVersion: WORKSHOP_IMAGE_NORMALIZER_VERSION,
    blobId: `sha256:${digest}`,
    sha256: digest,
    mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
    width: normalizedInfo.width,
    height: normalizedInfo.height,
    byteLength: normalized.byteLength,
    blurDataURL: `${WEBP_DATA_URL_PREFIX}${Buffer.from(lqip).toString('base64')}`,
  });
  return Object.freeze({
    bytes: Buffer.from(normalized),
    metadata: Object.freeze(metadata),
  });
}
