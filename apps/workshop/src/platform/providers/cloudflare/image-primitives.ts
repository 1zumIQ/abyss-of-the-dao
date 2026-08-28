import 'server-only';

import { env } from 'cloudflare:workers';
import { WEBP } from 'image-size/types/webp';

import {
  assertWorkshopWebpContainer,
  WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH,
  WORKSHOP_IMAGE_NORMALIZATION_PROFILE,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  WorkshopImageError,
  type WorkshopImageFailurePhase,
  type WorkshopImageProviderFailureReason,
  type WorkshopSourceImageMediaType,
} from '@/modules/assets/domain';

export const WEBP_DATA_URL_PREFIX = 'data:image/webp;base64,';
// Cloudflare Images defines WebP quality 100 as lossless output.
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
  return new Blob([Uint8Array.from(bytes)]).stream();
}

export type CloudflareImagesFailure = Readonly<{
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

export function signatureMediaType(bytes: Uint8Array): WorkshopSourceImageMediaType {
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
    if (
      signatureMediaType(bytes) !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE
      || !WEBP.validate(bytes)
    ) {
      throw new TypeError('Normalized output is not WebP');
    }
    assertWorkshopWebpContainer(bytes, options);
    const dimensions = WEBP.calculate(bytes);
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

export async function boundedBytes(
  stream: ReadableStream<Uint8Array>,
  maximumSize: number,
  phase?: WorkshopImageFailurePhase,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > maximumSize) {
        await reader.cancel();
        throw new WorkshopImageError(
          'NORMALIZED_SIZE_EXCEEDED',
          'Normalized image exceeds its byte limit',
          phase === undefined ? undefined : { phase },
        );
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    Uint8Array.from(bytes).buffer,
  );
  return Array.from(new Uint8Array(digest), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('');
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

export async function verifyProviderDecode(
  bytes: Uint8Array,
  expected: Readonly<{ width: number; height: number }>,
  maximumSize: number,
): Promise<void> {
  const info = requireRasterInfo(await env.IMAGES.info(imageStream(bytes)));
  if (
    info.format !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE
    || info.width !== expected.width
    || info.height !== expected.height
  ) throw new TypeError('Provider decode metadata does not match');

  // Force a complete provider decode; info alone may only inspect headers.
  const decoded = await env.IMAGES.input(imageStream(bytes)).output({
    format: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
    quality: CLOUDFLARE_LOSSLESS_WEBP_QUALITY,
    anim: WORKSHOP_IMAGE_NORMALIZATION_PROFILE.output.animated,
  });
  if (decoded.contentType() !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE) {
    throw new TypeError('Provider decode returned an unexpected media type');
  }
  await boundedBytes(decoded.image(), maximumSize);
}
