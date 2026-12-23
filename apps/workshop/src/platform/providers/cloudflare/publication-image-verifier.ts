import 'server-only';

import { Buffer } from 'node:buffer';
import { env } from 'cloudflare:workers';
import * as Effect from 'effect/Effect';

import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  normalizedPrivateImageMetadataSchemaV1,
  WORKSHOP_IMAGE_NORMALIZATION_PROFILE,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WorkshopImageError,
  type NormalizedPrivateImageMetadataV1,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@daoyuan/domain/normalized-image';
import {
  PublicationImageProviderError,
  PublicationImageVerificationError,
  type PublicationImageProviderPhase,
  type PublicationImageProviderReason,
  type PublicationImageVerificationReason,
} from '@daoyuan/publication/server/image-verifier-error';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  classifyCloudflareImagesFailure,
  CLOUDFLARE_LOSSLESS_WEBP_QUALITY,
  LQIP_MAX_BYTES,
  WEBP_DATA_URL_PREFIX,
  imageStream,
  inspectNormalizedWebp,
} from './image-primitives';

const refuse = (reason: PublicationImageVerificationReason, options?: ErrorOptions) => (
  Effect.fail(new PublicationImageVerificationError(reason, options))
);

/** Dimensions of a WebP the normalizer wrote; bytes that break its profile are refused. */
function inspectFrozenWebp(bytes: Uint8Array, lossless: boolean, reason: PublicationImageVerificationReason) {
  return Effect.try({
    try: () => inspectNormalizedWebp(bytes, { lossless }),
    catch: (cause) => new PublicationImageVerificationError(reason, { cause }),
  });
}

function providerFailure(
  phase: PublicationImageProviderPhase,
  reason: PublicationImageProviderReason,
  cause?: unknown,
): PublicationImageProviderError {
  const error = new PublicationImageProviderError(
    phase,
    reason,
    cause === undefined ? undefined : { cause },
  );
  reportWorkshopFailure(error, {
    level: 'warning',
    boundary: 'workflow',
    subsystem: 'publication',
    operation: 'verify_publication_image',
    errorProjection: {
      kind: 'PublicationImageProviderError',
      code: error.code,
      phase,
      reason,
    },
  });
  return error;
}

function fromProvider<Result>(
  phase: PublicationImageProviderPhase,
  operation: () => Result | PromiseLike<Result>,
): Effect.Effect<Result, PublicationImageProviderError> {
  return portStep(operation).pipe(Effect.mapError((error) => providerFailure(
    phase,
    error instanceof WorkshopImageError && error.code === 'NORMALIZED_SIZE_EXCEEDED'
      ? 'provider_output_limit'
      : classifyCloudflareImagesFailure(error).reason,
    error,
  )));
}

const verifyProviderDecode = Effect.fn('workshop.publication-image.verify-provider-decode')(function* (
  bytes: Uint8Array,
  expected: Readonly<{ width: number; height: number }>,
  maximumSize: number,
  image: 'main' | 'lqip',
) {
  const infoPhase = `${image}_info` as const;
  const info = yield* fromProvider(infoPhase, () => env.IMAGES.info(imageStream(bytes)));
  if (
    !('width' in info)
    || info.format !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE
    || info.width !== expected.width
    || info.height !== expected.height
  ) {
    return yield* Effect.fail(providerFailure(infoPhase, 'provider_decode_mismatch'));
  }

  // Force a complete provider decode; info alone may only inspect headers.
  const outputPhase = `${image}_output` as const;
  const decoded = yield* fromProvider(outputPhase, () => env.IMAGES
    .input(imageStream(bytes))
    .output({
      format: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      quality: CLOUDFLARE_LOSSLESS_WEBP_QUALITY,
      anim: WORKSHOP_IMAGE_NORMALIZATION_PROFILE.output.animated,
    }));
  const contentType = yield* fromProvider(outputPhase, () => decoded.contentType());
  if (contentType !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE) {
    return yield* Effect.fail(providerFailure(outputPhase, 'provider_output_mismatch'));
  }
  yield* fromProvider(`${image}_stream`, () => {
    let size = 0;
    return decoded.image().pipeTo(new WritableStream<Uint8Array>({
      write(chunk) {
        size += chunk.byteLength;
        if (size > maximumSize) {
          throw new WorkshopImageError(
            'NORMALIZED_SIZE_EXCEEDED',
            'Normalized image exceeds its byte limit',
          );
        }
      },
    }));
  });
});

export function verifyNormalizedPublicationImage(
  bytes: Uint8Array,
  rawExpected: NormalizedPrivateImageMetadataV1,
): Promise<void> {
  return runPromise(verifyNormalizedImage(bytes, rawExpected));
}

const verifyNormalizedImage = Effect.fn('workshop.publication-image.verify')(function* (
  bytes: Uint8Array,
  rawExpected: NormalizedPrivateImageMetadataV1,
) {
  const expected = normalizedPrivateImageMetadataSchemaV1.safeParse(rawExpected);
  if (!expected.success) return yield* refuse('metadata_invalid', { cause: expected.error });
  const { data } = expected;
  if (bytes.byteLength !== data.byteLength) return yield* refuse('byte_length_mismatch');
  if ((yield* portStep(() => digestSha256Hex(bytes))) !== data.sha256) return yield* refuse('digest_mismatch');

  const main = yield* inspectFrozenWebp(bytes, true, 'image_malformed');
  if (main.width !== data.width || main.height !== data.height) return yield* refuse('dimensions_mismatch');
  yield* verifyProviderDecode(bytes, data, WORKSHOP_RAW_IMAGE_MAX_BYTES, 'main');

  const lqipBytes = Buffer.from(data.blurDataURL.slice(WEBP_DATA_URL_PREFIX.length), 'base64');
  if (lqipBytes.byteLength <= 0 || lqipBytes.byteLength > LQIP_MAX_BYTES) return yield* refuse('lqip_size_invalid');
  const lqip = yield* inspectFrozenWebp(lqipBytes, false, 'lqip_malformed');
  const { maxEdge } = WORKSHOP_IMAGE_NORMALIZATION_PROFILE.lqip;
  if (lqip.width > maxEdge || lqip.height > maxEdge) return yield* refuse('lqip_dimensions_invalid');
  yield* verifyProviderDecode(lqipBytes, lqip, LQIP_MAX_BYTES, 'lqip');
});
