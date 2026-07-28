import 'server-only';

import { createHash } from 'node:crypto';

import sharp, { type Sharp } from 'sharp';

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

export {
  WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS,
} from './image-normalization-policy';
import {
  WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS,
} from './image-normalization-policy';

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

const BLOCKED_UNTRUSTED_IMAGE_LOADERS = Object.freeze([
  'VipsForeignLoadNsgif',
  'VipsForeignLoadTiff',
  'VipsForeignLoadVips',
]);

// Keep unsupported container decoders unreachable even if a future caller
// accidentally bypasses the signature allowlist below.
sharp.block({ operation: [...BLOCKED_UNTRUSTED_IMAGE_LOADERS] });

// libvips otherwise scales threads to the host CPU count for each 40 MP image.
// Multiple database permits may still make progress concurrently; one thread per
// pipeline keeps each permit's resident-memory ceiling predictable.
sharp.concurrency(1);

export type NormalizeWorkshopImageInput = Readonly<{
  bytes: Uint8Array;
  declaredMediaType: WorkshopSourceImageMediaType;
  purpose: WorkshopImageUploadPurpose;
}>;

export type NormalizeWorkshopImageOptions = Readonly<{
  signal?: AbortSignal;
  /** Test seam; production uses the fixed 45-second total compute deadline. */
  timeoutMs?: number;
}>;

export type NormalizedWorkshopImage = Readonly<{
  bytes: Buffer;
  metadata: NormalizedPrivateImageMetadata;
}>;

function normalizationDeadlineError(): WorkshopImageError {
  return new WorkshopImageError(
    'NORMALIZATION_FAILED',
    'Source image normalization exceeded its compute deadline',
  );
}

function normalizationAbortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException('Image normalization aborted', 'AbortError');
}

function requireComputeTimeout(timeoutMs: number): number {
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

async function runSharpOperation<Result>(
  pipeline: Sharp,
  operation: () => Promise<Result>,
  signal: AbortSignal,
  deadlineAt: number,
): Promise<Result> {
  signal.throwIfAborted();
  const remainingMs = deadlineAt - Date.now();
  if (remainingMs <= 0) throw normalizationDeadlineError();
  pipeline.timeout({ seconds: Math.max(1, Math.ceil(remainingMs / 1_000)) });

  return new Promise<Result>((resolve, reject) => {
    const abort = () => {
      pipeline.destroy();
      reject(normalizationAbortReason(signal));
    };
    signal.addEventListener('abort', abort, { once: true });
    operation().then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', abort);
    });
  });
}

function sourceDecodeError(error: unknown): WorkshopImageError {
  // Preserve the total-deadline error when the budget expires before libvips
  // starts metadata decoding. It is a compute timeout, not corrupt input.
  if (error instanceof WorkshopImageError) return error;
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

function readSourceSignatureMediaType(
  bytes: Uint8Array,
): WorkshopSourceImageMediaType {
  if (
    bytes.byteLength >= 3
    && bytes[0] === 0xff
    && bytes[1] === 0xd8
    && bytes[2] === 0xff
  ) {
    return 'image/jpeg';
  }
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
  ) {
    return 'image/png';
  }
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
  ) {
    return 'image/webp';
  }
  throw new WorkshopImageError(
    'SOURCE_DECODE_FAILED',
    'Source image signature must be JPEG, PNG, or WebP',
  );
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
  options: NormalizeWorkshopImageOptions = {},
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
  const signatureMediaType = readSourceSignatureMediaType(sourceBytes);
  if (signatureMediaType !== parsedMediaType.data) {
    throw new WorkshopImageError(
      'SOURCE_MEDIA_TYPE_MISMATCH',
      'Declared source media type does not match the image signature',
    );
  }
  const timeoutMs = requireComputeTimeout(
    options.timeoutMs ?? WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS,
  );
  const controller = new AbortController();
  const forwardAbort = () => controller.abort(options.signal?.reason);
  options.signal?.addEventListener('abort', forwardAbort, { once: true });
  if (options.signal?.aborted) forwardAbort();
  const deadlineAt = Date.now() + timeoutMs;
  const timer = setTimeout(() => {
    controller.abort(normalizationDeadlineError());
  }, timeoutMs);

  try {
    let sourceMetadata: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
    try {
      const metadataPipeline = sharp(sourceBytes, SOURCE_DECODE_OPTIONS);
      sourceMetadata = await runSharpOperation(
        metadataPipeline,
        () => metadataPipeline.metadata(),
        controller.signal,
        deadlineAt,
      );
    } catch (error) {
      if (controller.signal.aborted) throw normalizationAbortReason(controller.signal);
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

    // Sharp removes EXIF/XMP/ICC metadata by default. Do not add
    // keepMetadata/withMetadata here.
    const oriented = sharp(sourceBytes, {
      ...SOURCE_DECODE_OPTIONS,
      animated: false,
    }).autoOrient();
    const normalizer = parsedPurpose.data === 'cover'
      ? WORKSHOP_COVER_IMAGE_NORMALIZER_OPTIONS
      : WORKSHOP_ASSET_IMAGE_NORMALIZER_OPTIONS;
    let normalized: Awaited<ReturnType<ReturnType<typeof sharp>['toBuffer']>>;
    try {
      const normalizedPipeline = oriented.clone()
        .resize(normalizer.resize)
        .webp(normalizer.webp);
      normalized = await runSharpOperation(
        normalizedPipeline,
        () => normalizedPipeline.toBuffer({ resolveWithObject: true }),
        controller.signal,
        deadlineAt,
      );
    } catch (error) {
      if (controller.signal.aborted) throw normalizationAbortReason(controller.signal);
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

    let lqip: Awaited<ReturnType<ReturnType<typeof sharp>['toBuffer']>>;
    try {
      const lqipPipeline = oriented.clone()
        .resize(WORKSHOP_IMAGE_LQIP_OPTIONS.resize)
        .webp(WORKSHOP_IMAGE_LQIP_OPTIONS.webp);
      lqip = await runSharpOperation(
        lqipPipeline,
        () => lqipPipeline.toBuffer({ resolveWithObject: true }),
        controller.signal,
        deadlineAt,
      );
    } catch (error) {
      if (controller.signal.aborted) throw normalizationAbortReason(controller.signal);
      throw normalizationError(error);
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
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', forwardAbort);
  }
}
