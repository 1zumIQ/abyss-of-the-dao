import 'server-only';

import { Buffer } from 'node:buffer';

import { env } from 'cloudflare:workers';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';

import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { declareFailures, portStep } from '@daoyuan/effect-kit/ports';
import { runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import {
  normalizedPrivateImageMetadataSchemaV1,
  stripWorkshopWebpMetadata,
  WORKSHOP_IMAGE_NORMALIZATION_PROFILE,
  WORKSHOP_IMAGE_LQIP_MAX_EDGE,
  WorkshopImageError,
  type WorkshopImageFailurePhase,
} from '@daoyuan/domain/assets';
import { WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION } from '@daoyuan/domain/dymod/contracts';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@daoyuan/domain/normalized-image';
import {
  type NormalizedWorkshopImage,
  type NormalizeWorkshopImageInput,
  type NormalizeWorkshopImageOptions,
} from '@daoyuan/assets/server/image-normalizer-contract';
import {
  requireWorkshopImageComputeTimeout,
  requireWorkshopImageDimensions,
  requireWorkshopImageInput,
} from '@daoyuan/assets/server/image-normalization-policy';

import {
  boundedBytes,
  CLOUDFLARE_LOSSLESS_WEBP_QUALITY,
  LQIP_MAX_BYTES,
  WEBP_DATA_URL_PREFIX,
  classifyCloudflareImagesFailure,
  imageStream,
  inspectNormalizedWebp,
  isAnimatedPng,
  isAnimatedWebp,
  requireByteLimit,
  requireRasterInfo,
} from './image-primitives';

// Hosted Images caps EXIF and XMP at 64 KB each, so the metadata strip removes
// at most those two chunks with their headers and pad bytes. A provider read
// may exceed an output's persisted cap by that much; the cap itself applies to
// the stripped bytes.
const HOSTED_METADATA_ALLOWANCE = 2 * (8 + 64 * 1024 + 1);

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
  phase: WorkshopImageFailurePhase,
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
    { phase },
  );
}

/** Checks between the provider's calls; the caller's abort interrupts the run itself. */
function withinDeadline(deadlineAt: number): Effect.Effect<void, WorkshopImageError> {
  return Effect.flatMap(Clock.currentTimeMillis, (now) => (now > deadlineAt
    ? Effect.fail(new WorkshopImageError(
        'NORMALIZATION_FAILED',
        'Source image normalization exceeded its compute deadline',
        { phase: 'compute_deadline' },
      ))
    : Effect.void));
}

/** Runs image checks that throw their refusal; anything else they throw is a bug. */
function checked<A>(check: () => A): Effect.Effect<A, WorkshopImageError> {
  return declareFailures(
    Effect.try({ try: check, catch: (raised) => raised }),
    (raised) => (raised instanceof WorkshopImageError ? raised : undefined),
  );
}

function sourceProviderFailure(
  error: unknown,
  phase: WorkshopImageFailurePhase,
  unavailableMessage: string,
): WorkshopImageError {
  const failure = classifyCloudflareImagesFailure(error);
  if (failure.inputFailure !== null) {
    return new WorkshopImageError(
      failure.inputFailure === 'area_limit'
        ? 'SOURCE_PIXEL_LIMIT_EXCEEDED'
        : 'SOURCE_DECODE_FAILED',
      failure.inputFailure === 'area_limit'
        ? 'Source image exceeds the provider pixel limit'
        : 'Source image could not be decoded',
      { cause: error, phase, reason: failure.reason },
    );
  }
  return new WorkshopImageError(
    'NORMALIZATION_PROVIDER_UNAVAILABLE',
    unavailableMessage,
    { cause: error, phase, reason: failure.reason },
  );
}

const transform = Effect.fn('workshop.image-normalizer.transform')(function* (
  bytes: Uint8Array,
  width: number,
  height: number,
  quality: number,
  maximumSize: number,
  phases: Readonly<{
    transform: WorkshopImageFailurePhase;
    outputValidation: WorkshopImageFailurePhase;
  }>,
) {
  const output = yield* portStep(() => env.IMAGES
    .input(imageStream(bytes))
    .transform({ width, height, fit: 'scale-down' })
    .output({
      format: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      quality,
      anim: WORKSHOP_IMAGE_NORMALIZATION_PROFILE.output.animated,
    })).pipe(Effect.mapError((error) => sourceProviderFailure(
    error,
    phases.transform,
    'Image provider could not transform the source image',
  )));

  const contentType = yield* Effect.try({
    try: () => output.contentType(),
    catch: (error) => sourceProviderFailure(
      error,
      phases.outputValidation,
      'Image provider could not describe transformed bytes',
    ),
  });
  if (contentType !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE) {
    return yield* Effect.fail(new WorkshopImageError(
      'NORMALIZATION_FAILED',
      'Image provider returned an unexpected media type',
      { phase: phases.outputValidation },
    ));
  }

  const transformed = yield* portStep(() => output.image()).pipe(
    Effect.flatMap((image) => boundedBytes(
      image,
      maximumSize + HOSTED_METADATA_ALLOWANCE,
      phases.outputValidation,
    )),
    Effect.mapError((error) => error instanceof WorkshopImageError ? error : sourceProviderFailure(
      error,
      phases.outputValidation,
      'Image provider could not stream transformed bytes',
    )),
  );
  // Under its default `metadata=copyright` mode hosted Images still writes EXIF
  // and XMP chunks for a source that carries them, and the binding has no
  // option to turn that off, so the adapter completes the metadata removal.
  return yield* checked(() => requireByteLimit(
    stripWorkshopWebpMetadata(transformed),
    maximumSize,
    phases.outputValidation,
  ));
});

export function normalizeWorkshopImage(
  input: NormalizeWorkshopImageInput,
  { runner, signal, timeoutMs }: NormalizeWorkshopImageOptions & Readonly<{
    /** Its clock measures the compute deadline; tests pass a virtual one. */
    runner?: EffectRunner;
  }> = {},
): Promise<NormalizedWorkshopImage> {
  // An already aborted caller must not reach the paid provider, whose first call starts in the run's first step.
  return runPromise(signal?.aborted ? Effect.interrupt : normalize(input, timeoutMs), {
    ...(signal === undefined ? {} : { signal }),
    ...(runner === undefined ? {} : { runner }),
  });
}

const normalize = Effect.fn('workshop.image-normalizer.normalize')(function* (
  input: NormalizeWorkshopImageInput,
  timeoutMs: number | undefined,
) {
  const signature = yield* checked(() => requireWorkshopImageInput(input));
  if (yield* checked(() => (signature === 'image/png' && isAnimatedPng(input.bytes))
    || (signature === 'image/webp' && isAnimatedWebp(input.bytes)))) {
    return yield* Effect.fail(new WorkshopImageError(
      'SOURCE_ANIMATION_NOT_ALLOWED',
      'Animated images are not supported',
    ));
  }

  const deadlineAt = (yield* Clock.currentTimeMillis) + requireWorkshopImageComputeTimeout(timeoutMs);
  const sourceInfo = yield* portStep(() => env.IMAGES.info(imageStream(input.bytes))).pipe(
    Effect.mapError((error) => sourceProviderFailure(
      error,
      'source_provider_info',
      'Image provider could not inspect the source image',
    )),
    Effect.flatMap((info) => checked(() => requireRasterInfo(info))),
  );
  if (sourceInfo.format !== signature) {
    return yield* Effect.fail(new WorkshopImageError(
      'SOURCE_MEDIA_TYPE_MISMATCH',
      'Decoded source media type does not match the image signature',
    ));
  }
  yield* withinDeadline(deadlineAt);
  yield* checked(() => requireWorkshopImageDimensions(sourceInfo.width, sourceInfo.height));

  const [normalized, lqip] = yield* Effect.all([
    transform(
      input.bytes,
      WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
      WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
      CLOUDFLARE_LOSSLESS_WEBP_QUALITY,
      WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      {
        transform: 'main_transform',
        outputValidation: 'main_output_validation',
      },
    ),
    transform(
      input.bytes,
      WORKSHOP_IMAGE_LQIP_MAX_EDGE,
      WORKSHOP_IMAGE_LQIP_MAX_EDGE,
      70,
      LQIP_MAX_BYTES,
      {
        transform: 'lqip_transform',
        outputValidation: 'lqip_output_validation',
      },
    ),
  ], { concurrency: 'unbounded' });
  yield* withinDeadline(deadlineAt);

  const normalizedInfo = yield* checked(() => {
    const main = inspectNormalizedWebp(normalized, {
      lossless: true,
      phase: 'main_output_validation',
    });
    requireBoundedScaleDownProjection(
      sourceInfo,
      main,
      WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
      'main_frame_projection',
      true,
    );
    requireBoundedScaleDownProjection(
      main,
      inspectNormalizedWebp(lqip, { lossless: false, phase: 'lqip_output_validation' }),
      WORKSHOP_IMAGE_LQIP_MAX_EDGE,
      'lqip_frame_projection',
    );
    return main;
  });
  const digest = yield* portStep(() => digestSha256Hex(normalized));
  yield* withinDeadline(deadlineAt);

  const metadata = normalizedPrivateImageMetadataSchemaV1.parse({
    normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
    blobId: `sha256:${digest}`,
    sha256: digest,
    mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
    width: normalizedInfo.width,
    height: normalizedInfo.height,
    byteLength: normalized.byteLength,
    blurDataURL: `${WEBP_DATA_URL_PREFIX}${Buffer.from(lqip).toString('base64')}`,
  });
  return Object.freeze({
    // A view: `normalized` is this call's own array, and copying it would hold both in the isolate.
    bytes: Buffer.from(normalized.buffer, normalized.byteOffset, normalized.byteLength),
    metadata: Object.freeze(metadata),
  });
});
