import 'server-only';

import * as Clock from 'effect/Clock';
import sharp, { type Sharp } from 'sharp';
import {
  inspectStaticImage,
  normalizeStaticWebp,
} from '@daoyuan/data/image-normalizer';

import {
  normalizedPrivateImageMetadataSchemaV1,
  WORKSHOP_IMAGE_LQIP_OPTIONS,
  WORKSHOP_IMAGE_NORMALIZER_OPTIONS,
  WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
  WorkshopImageError,
  type WorkshopSourceImageMediaType,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@daoyuan/domain/normalized-image';
import { WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION } from '@daoyuan/domain/dymod/contracts';
import type {
  NormalizedWorkshopImage,
  NormalizeWorkshopImageInput,
  NormalizeWorkshopImageOptions,
} from './image-normalizer-contract';

import { liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';

import { runWorkshopAssetCallWithin } from './deadline';
import {
  requireWorkshopImageComputeTimeout,
  requireWorkshopImageDimensions,
  requireWorkshopImageInput,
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
// Multiple admitted normalizations may still make progress concurrently; one thread
// per pipeline keeps each one's resident-memory ceiling predictable.
sharp.concurrency(1);

function normalizationDeadlineError(): WorkshopImageError {
  return new WorkshopImageError(
    'NORMALIZATION_FAILED',
    'Source image normalization exceeded its compute deadline',
    { phase: 'compute_deadline' },
  );
}

function normalizationAbortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException('Image normalization aborted', 'AbortError');
}

async function runSharpOperation<Result>(
  pipeline: Sharp,
  operation: () => Promise<Result>,
  signal: AbortSignal,
  remainingMs: () => number,
): Promise<Result> {
  signal.throwIfAborted();
  const remaining = remainingMs();
  if (remaining <= 0) throw normalizationDeadlineError();
  pipeline.timeout({ seconds: Math.max(1, Math.ceil(remaining / 1_000)) });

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
    { cause: error, phase: 'source_decode' },
  );
}

function normalizationError(
  error: unknown,
  phase: 'main_transform' | 'normalizer_output_validation',
): WorkshopImageError {
  return new WorkshopImageError(
    'NORMALIZATION_FAILED',
    'Source image could not be normalized to static WebP',
    { cause: error, phase },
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

export type NormalizeWorkshopImageRunOptions = NormalizeWorkshopImageOptions & Readonly<{
  /** Runs the compute deadline; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>;

/**
 * Normalizes one source image to static WebP within one total compute
 * deadline across metadata, main output and LQIP. The deadline runs on the
 * runner's clock: when it passes, every running libvips pipeline is destroyed
 * and the call fails with `NORMALIZATION_FAILED` at `compute_deadline`; the
 * caller's abort fails it with the caller's reason.
 */
export async function normalizeWorkshopImage(
  input: NormalizeWorkshopImageInput,
  options: NormalizeWorkshopImageRunOptions = {},
): Promise<NormalizedWorkshopImage> {
  const declaredMediaType = requireWorkshopImageInput(input);
  const sourceBytes = Buffer.from(
    input.bytes.buffer,
    input.bytes.byteOffset,
    input.bytes.byteLength,
  );
  const timeoutMs = requireWorkshopImageComputeTimeout(options.timeoutMs);
  const runner = options.runner ?? liveRunner;
  const clockMs = () => runner.runSync(Clock.currentTimeMillis);
  const deadlineAt = clockMs() + timeoutMs;
  return runWorkshopAssetCallWithin(
    (signal) => normalizeWithinDeadline(sourceBytes, declaredMediaType, signal, () => deadlineAt - clockMs()),
    { operation: 'image_normalize_compute', durationMs: timeoutMs, expired: normalizationDeadlineError },
    { runner, ...(options.signal === undefined ? {} : { signal: options.signal }) },
  );
}

async function normalizeWithinDeadline(
  sourceBytes: Buffer,
  declaredMediaType: WorkshopSourceImageMediaType,
  signal: AbortSignal,
  remainingMs: () => number,
): Promise<NormalizedWorkshopImage> {
  let sourceMetadata: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
  try {
    sourceMetadata = await inspectStaticImage(
      sourceBytes,
      SOURCE_DECODE_OPTIONS,
      (pipeline, operation) => runSharpOperation(
        pipeline,
        operation,
        signal,
        remainingMs,
      ),
    );
  } catch (error) {
    if (signal.aborted) throw normalizationAbortReason(signal);
    throw sourceDecodeError(error);
  }

  const sourceMediaType = readSourceMediaType(sourceMetadata.format);
  if (sourceMediaType !== declaredMediaType) {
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
  requireWorkshopImageDimensions(sourceMetadata.width, sourceMetadata.height);

  let normalized: Awaited<ReturnType<typeof normalizeStaticWebp>>;
  try {
    normalized = await normalizeStaticWebp(
      sourceBytes,
      {
        image: WORKSHOP_IMAGE_NORMALIZER_OPTIONS,
        lqip: WORKSHOP_IMAGE_LQIP_OPTIONS,
        blurDataURLMaxLength: WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH,
      },
      SOURCE_DECODE_OPTIONS,
      (pipeline, operation) => runSharpOperation(
        pipeline,
        operation,
        signal,
        remainingMs,
      ),
    );
  } catch (error) {
    if (signal.aborted) throw normalizationAbortReason(signal);
    throw normalizationError(error, 'main_transform');
  }

  if (normalized.bytes.byteLength > WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES) {
    throw new WorkshopImageError(
      'NORMALIZED_SIZE_EXCEEDED',
      `Normalized image must not exceed ${WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES} bytes`,
    );
  }

  const bytes = normalized.bytes;
  const sha256 = normalized.metadata.sha256;
  let metadata: NormalizedWorkshopImage['metadata'];
  try {
    metadata = normalizedPrivateImageMetadataSchemaV1.parse({
      normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
      blobId: `sha256:${sha256}`,
      sha256,
      mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      width: normalized.metadata.width,
      height: normalized.metadata.height,
      byteLength: bytes.byteLength,
      blurDataURL: normalized.metadata.blurDataURL,
    });
  } catch (error) {
    throw normalizationError(error, 'normalizer_output_validation');
  }

  return Object.freeze({ bytes, metadata: Object.freeze(metadata) });
}
