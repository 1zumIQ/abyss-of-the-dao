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

function verificationFailure(cause?: unknown): never {
  throw new PublicationImageVerificationError(
    cause === undefined ? undefined : { cause },
  );
}

function decodeBlurDataURL(value: string): Uint8Array {
  const bytes = Buffer.from(value.slice(WEBP_DATA_URL_PREFIX.length), 'base64');
  if (bytes.byteLength <= 0 || bytes.byteLength > LQIP_MAX_BYTES) {
    verificationFailure();
  }
  return bytes;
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
  if (!expected.success) verificationFailure(expected.error);
  if (
    bytes.byteLength !== expected.data.byteLength
    || (yield* portStep(() => digestSha256Hex(bytes))) !== expected.data.sha256
  ) verificationFailure();

  const { data } = expected;
  yield* Effect.gen(function* () {
    const normalizedInfo = inspectNormalizedWebp(bytes, { lossless: true });
    if (
      normalizedInfo.width !== data.width
      || normalizedInfo.height !== data.height
    ) verificationFailure();
    yield* verifyProviderDecode(
      bytes,
      data,
      WORKSHOP_RAW_IMAGE_MAX_BYTES,
      'main',
    );

    const lqipBytes = decodeBlurDataURL(data.blurDataURL);
    const lqipInfo = inspectNormalizedWebp(lqipBytes, { lossless: false });
    if (
      lqipInfo.width > WORKSHOP_IMAGE_NORMALIZATION_PROFILE.lqip.maxEdge
      || lqipInfo.height > WORKSHOP_IMAGE_NORMALIZATION_PROFILE.lqip.maxEdge
    ) verificationFailure();
    yield* verifyProviderDecode(lqipBytes, lqipInfo, LQIP_MAX_BYTES, 'lqip');
  }).pipe(
    // The checks throw their verification failure; anything else they raise is one too.
    Effect.catchDefect(Effect.fail),
    Effect.mapError((error) => (
      error instanceof PublicationImageVerificationError
      || error instanceof PublicationImageProviderError
    ) ? error : new PublicationImageVerificationError({ cause: error })),
  );
});
