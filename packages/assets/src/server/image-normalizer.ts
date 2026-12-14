import 'server-only';

import * as Clock from 'effect/Clock';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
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

import { nextEvent } from '@daoyuan/effect-kit/dom';
import { portStep } from '@daoyuan/effect-kit/ports';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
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

/** Runs one libvips operation for the data package's Promise pipeline runner. */
function runSharpOperation<Result>(
  pipeline: Sharp,
  operation: () => Promise<Result>,
  signal: AbortSignal,
  remainingMs: () => number,
): Promise<Result> {
  return runPromise(Effect.suspend(() => {
    if (signal.aborted) return Effect.fail(signal.reason);
    const remaining = remainingMs();
    if (remaining <= 0) return Effect.fail(normalizationDeadlineError());
    pipeline.timeout({ seconds: Math.max(1, Math.ceil(remaining / 1_000)) });
    const aborted = nextEvent(signal, 'abort').pipe(Effect.flatMap(() => {
      pipeline.destroy();
      return Effect.fail(normalizationAbortReason(signal));
    }));
    return portStep(() => operation()).pipe(Effect.raceFirst(aborted));
  }));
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
export function normalizeWorkshopImage(
  input: NormalizeWorkshopImageInput,
  options: NormalizeWorkshopImageRunOptions = {},
): Promise<NormalizedWorkshopImage> {
  const runner = options.runner ?? liveRunner;
  return runPromise(normalizeWithinComputeDeadline(input, options, runner), { runner });
}

const normalizeWithinComputeDeadline = Effect.fn('assets.normalize-workshop-image')(function* (
  input: NormalizeWorkshopImageInput,
  options: NormalizeWorkshopImageOptions,
  runner: EffectRunner,
) {
  const declaredMediaType = requireWorkshopImageInput(input);
  const sourceBytes = Buffer.from(
    input.bytes.buffer,
    input.bytes.byteOffset,
    input.bytes.byteLength,
  );
  const timeoutMs = requireWorkshopImageComputeTimeout(options.timeoutMs);
  // libvips pipelines read the remaining budget synchronously, on the same clock as the deadline.
  const clockMs = () => runner.runSync(Clock.currentTimeMillis);
  const deadlineAt = (yield* Clock.currentTimeMillis) + timeoutMs;
  // Aborted when the caller aborts or the deadline interrupts the work: it destroys every running pipeline.
  const pipelines = new AbortController();
  const signal = options.signal === undefined
    ? pipelines.signal
    : AbortSignal.any([options.signal, pipelines.signal]);
  return yield* normalizeWithinDeadline(sourceBytes, declaredMediaType, signal, () => deadlineAt - clockMs()).pipe(
    Effect.onInterrupt(() => Effect.sync(() => pipelines.abort())),
    Effect.timeoutOrElse({
      duration: Duration.millis(timeoutMs),
      orElse: () => Effect.fail(normalizationDeadlineError()),
    }),
    Effect.withSpan('assets.image_normalize_compute'),
  );
});

const normalizeWithinDeadline = Effect.fn('assets.normalize-within-deadline')(function* (
  sourceBytes: Buffer,
  declaredMediaType: WorkshopSourceImageMediaType,
  signal: AbortSignal,
  remainingMs: () => number,
) {
  const runSharp = <Result>(pipeline: Sharp, operation: () => Promise<Result>) => runSharpOperation(
    pipeline,
    operation,
    signal,
    remainingMs,
  );
  const sourceMetadata = yield* portStep(() => inspectStaticImage(sourceBytes, SOURCE_DECODE_OPTIONS, runSharp)).pipe(
    Effect.mapError((error) => signal.aborted ? normalizationAbortReason(signal) : sourceDecodeError(error)),
  );

  const sourceMediaType = readSourceMediaType(sourceMetadata.format);
  if (sourceMediaType !== declaredMediaType) {
    return yield* Effect.fail(new WorkshopImageError(
      'SOURCE_MEDIA_TYPE_MISMATCH',
      'Declared source media type does not match the decoded image',
    ));
  }

  if ((sourceMetadata.pages ?? 1) !== 1) {
    return yield* Effect.fail(new WorkshopImageError(
      'SOURCE_ANIMATION_NOT_ALLOWED',
      'Animated images are not supported',
    ));
  }
  requireWorkshopImageDimensions(sourceMetadata.width, sourceMetadata.height);

  const normalized = yield* portStep(() => normalizeStaticWebp(
    sourceBytes,
    {
      image: WORKSHOP_IMAGE_NORMALIZER_OPTIONS,
      lqip: WORKSHOP_IMAGE_LQIP_OPTIONS,
      blurDataURLMaxLength: WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH,
    },
    SOURCE_DECODE_OPTIONS,
    runSharp,
  )).pipe(
    Effect.mapError((error) => signal.aborted ? normalizationAbortReason(signal) : normalizationError(error, 'main_transform')),
  );

  if (normalized.bytes.byteLength > WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES) {
    return yield* Effect.fail(new WorkshopImageError(
      'NORMALIZED_SIZE_EXCEEDED',
      `Normalized image must not exceed ${WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES} bytes`,
    ));
  }

  const bytes = normalized.bytes;
  const sha256 = normalized.metadata.sha256;
  const metadata = yield* Effect.try({
    try: (): NormalizedWorkshopImage['metadata'] => normalizedPrivateImageMetadataSchemaV1.parse({
      normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
      blobId: `sha256:${sha256}`,
      sha256,
      mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      width: normalized.metadata.width,
      height: normalized.metadata.height,
      byteLength: bytes.byteLength,
      blurDataURL: normalized.metadata.blurDataURL,
    }),
    catch: (error) => normalizationError(error, 'normalizer_output_validation'),
  });

  return Object.freeze({ bytes, metadata: Object.freeze(metadata) }) satisfies NormalizedWorkshopImage;
});
