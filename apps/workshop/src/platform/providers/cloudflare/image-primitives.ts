import 'server-only';

import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';

import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { View } from 'image-size/types/view';
import { WEBP } from 'image-size/types/webp';
import { readWorkshopImageSignature } from '@daoyuan/assets/server/image-normalization-policy';

import {
  assertWorkshopWebpContainer,
  WorkshopImageError,
  type WorkshopImageFailurePhase,
  type WorkshopImageProviderFailureReason,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@daoyuan/domain/normalized-image';

export const WEBP_DATA_URL_PREFIX = `data:${WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE};base64,`;
// Cloudflare Images defines WebP quality 100 as lossless output. Miniflare's
// local Images emulator (`wrangler dev --local`) ignores the quality and always
// encodes lossy WebP without metadata, so only the remote binding that
// development configures shows how hosted output meets this profile.
export const CLOUDFLARE_LOSSLESS_WEBP_QUALITY = 100;
export const LQIP_MAX_BYTES = Math.floor(
  (WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH - WEBP_DATA_URL_PREFIX.length) * 3 / 4,
);
// Wrangler's ImagesError contract and Cloudflare's public error table own these codes.
const CLOUDFLARE_IMAGES_INVALID_INPUT_CODE = 9412;
const CLOUDFLARE_IMAGES_INPUT_AREA_LIMIT_CODE = 9413;
const CLOUDFLARE_IMAGES_USAGE_LIMIT_CODE = 9422;
const CLOUDFLARE_IMAGES_BINDING_UNAVAILABLE_CODE = 9432;
const CLOUDFLARE_IMAGES_INTERNAL_ERROR_CODES = new Set([
  9424,
  9516,
  9517,
  9518,
]);

export function imageStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  // The caller keeps these bytes unchanged until the provider consumes them.
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

type CloudflareImagesFailure = Readonly<{
  inputFailure: 'invalid_image' | 'area_limit' | null;
  reason: WorkshopImageProviderFailureReason;
}>;

export function classifyCloudflareImagesFailure(
  error: unknown,
): CloudflareImagesFailure {
  let code: unknown;
  try {
    code = typeof error === 'object' && error !== null
      ? Reflect.get(error, 'code')
      : undefined;
  } catch {
    code = undefined;
  }
  if (code === CLOUDFLARE_IMAGES_INVALID_INPUT_CODE) {
    return { inputFailure: 'invalid_image', reason: 'provider_invalid_input' };
  }
  if (code === CLOUDFLARE_IMAGES_INPUT_AREA_LIMIT_CODE) {
    return { inputFailure: 'area_limit', reason: 'provider_input_area_limit' };
  }
  if (code === CLOUDFLARE_IMAGES_USAGE_LIMIT_CODE) {
    return { inputFailure: null, reason: 'provider_usage_limit' };
  }
  if (code === CLOUDFLARE_IMAGES_BINDING_UNAVAILABLE_CODE) {
    return { inputFailure: null, reason: 'provider_binding_unavailable' };
  }
  if (typeof code === 'number' && CLOUDFLARE_IMAGES_INTERNAL_ERROR_CODES.has(code)) {
    return { inputFailure: null, reason: 'provider_internal_error' };
  }
  return {
    inputFailure: null,
    reason: typeof code === 'number' ? 'provider_rejected' : 'provider_exception',
  };
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

export function isAnimatedPng(bytes: Uint8Array): boolean {
  let offset = 8;
  while (offset + 12 <= bytes.byteLength) {
    const length = new DataView(
      bytes.buffer,
      bytes.byteOffset + offset,
      4,
    ).getUint32(0);
    if (ascii(bytes, offset + 4, 4) === 'acTL') return true;
    offset += 12 + length;
  }
  return false;
}

export function inspectWebpChunks(
  bytes: Uint8Array,
  options: Readonly<{ requireExactContainer?: boolean }> = {},
): Readonly<{
  animated: boolean;
  metadata: boolean;
}> {
  let animated = false;
  let metadata = false;
  if (
    options.requireExactContainer === true
    && (
      bytes.byteLength < 12
      || new DataView(bytes.buffer, bytes.byteOffset + 4, 4).getUint32(0, true) + 8
        !== bytes.byteLength
    )
  ) {
    throw new WorkshopImageError(
      'SOURCE_DECODE_FAILED',
      'WebP container length is invalid',
    );
  }
  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const kind = ascii(bytes, offset, 4);
    const length = new DataView(
      bytes.buffer,
      bytes.byteOffset + offset + 4,
      4,
    ).getUint32(0, true);
    const dataOffset = offset + 8;
    if (dataOffset + length > bytes.byteLength) {
      throw new WorkshopImageError(
        'SOURCE_DECODE_FAILED',
        'WebP chunk boundaries are invalid',
      );
    }
    if (kind === 'ANIM' || kind === 'ANMF') animated = true;
    if (kind === 'EXIF' || kind === 'ICCP' || kind === 'XMP ') metadata = true;
    if (kind === 'VP8X' && length > 0 && (bytes[dataOffset]! & 0x02) !== 0) {
      animated = true;
    }
    offset = dataOffset + length + (length % 2);
  }
  if (options.requireExactContainer === true && offset !== bytes.byteLength) {
    throw new WorkshopImageError(
      'SOURCE_DECODE_FAILED',
      'WebP chunk boundaries are invalid',
    );
  }
  return Object.freeze({ animated, metadata });
}

export function inspectNormalizedWebp(
  bytes: Uint8Array,
  options: Readonly<{
    lossless: boolean;
    phase?: WorkshopImageFailurePhase;
  }>,
): Readonly<{
  width: number;
  height: number;
}> {
  try {
    // image-size's readers take its byte view, not the bytes themselves.
    const view = View.from(bytes);
    if (
      readWorkshopImageSignature(bytes) !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE
      || !WEBP.validate(view)
    ) {
      throw new TypeError('Normalized output is not WebP');
    }
    assertWorkshopWebpContainer(bytes, options);
    const dimensions = WEBP.calculate(view);
    if (
      !Number.isSafeInteger(dimensions.width)
      || !Number.isSafeInteger(dimensions.height)
      || dimensions.width <= 0
      || dimensions.height <= 0
      || dimensions.width > WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE
      || dimensions.height > WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE
    ) {
      throw new TypeError('Normalized output dimensions are invalid');
    }
    return Object.freeze({
      width: dimensions.width,
      height: dimensions.height,
    });
  } catch (error) {
    throw new WorkshopImageError(
      'NORMALIZATION_FAILED',
      'Normalized image metadata is invalid',
      {
        cause: error,
        ...(options.phase === undefined ? {} : { phase: options.phase }),
      },
    );
  }
}

function normalizedSizeExceeded(phase?: WorkshopImageFailurePhase): WorkshopImageError {
  return new WorkshopImageError(
    'NORMALIZED_SIZE_EXCEEDED',
    'Normalized image exceeds its byte limit',
    phase === undefined ? undefined : { phase },
  );
}

export function requireByteLimit(
  bytes: Uint8Array,
  maximumSize: number,
  phase?: WorkshopImageFailurePhase,
): Uint8Array {
  if (bytes.byteLength > maximumSize) throw normalizedSizeExceeded(phase);
  return bytes;
}

/**
 * Reads a stream to its end, cancelling it once it passes `maximumSize`, or
 * when the read is interrupted so the provider stops buffering an unread body.
 */
export function boundedBytes(
  stream: ReadableStream<Uint8Array>,
  maximumSize: number,
  phase?: WorkshopImageFailurePhase,
): Effect.Effect<Uint8Array, unknown> {
  return Effect.acquireUseRelease(
    Effect.sync(() => stream.getReader()),
    (reader) => Effect.gen(function* () {
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (true) {
        const next = yield* portStep(() => reader.read());
        if (next.done) break;
        size += next.value.byteLength;
        if (size > maximumSize) {
          yield* portStep(() => reader.cancel());
          return yield* Effect.fail(normalizedSizeExceeded(phase));
        }
        chunks.push(next.value);
      }
      const result = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return result;
    }),
    (reader, exit) => Effect.sync(() => {
      if (Exit.hasInterrupts(exit)) {
        // The cancel starts before the lock is released, so the provider stops
        // buffering a body nobody will read.
        fork(portStep(() => reader.cancel()).pipe(
          // Provider cleanup for an interrupted read; a stalled or failed cancel must not hold the interruption open.
          Effect.ignore,
        ));
      }
      reader.releaseLock();
    }),
  );
}

export function sha256(bytes: Uint8Array): Promise<string> {
  return digestSha256Hex(bytes);
}

export function requireRasterInfo(
  info: Awaited<ReturnType<ImagesBinding['info']>>,
) {
  if (!('width' in info)) {
    throw new WorkshopImageError(
      'SOURCE_MEDIA_TYPE_UNSUPPORTED',
      'Source image must be JPEG, PNG, or WebP',
    );
  }
  return info;
}
