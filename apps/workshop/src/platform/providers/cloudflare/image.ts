import 'server-only';

import { Buffer } from 'node:buffer';

import { env } from 'cloudflare:workers';
import { WEBP } from 'image-size/types/webp';

import {
  assertWorkshopWebpContainer,
  normalizedPrivateImageMetadataSchema,
  normalizedPrivateImageMetadataSchemaV2,
  WORKSHOP_IMAGE_NORMALIZATION_PROFILE,
  WORKSHOP_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH,
  WORKSHOP_IMAGE_LQIP_MAX_EDGE,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
  WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
  WorkshopImageError,
  workshopSourceImageMediaTypeSchema,
  type NormalizedPrivateImageMetadata,
  type WorkshopSourceImageMediaType,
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
  PublicationImageVerificationError,
} from '@/modules/publication/server/image-verifier-error';

const WEBP_DATA_URL_PREFIX = 'data:image/webp;base64,';
// Cloudflare Images defines WebP quality 100 as lossless output.
const CLOUDFLARE_LOSSLESS_WEBP_QUALITY = 100;
const LQIP_MAX_BYTES = Math.floor(
  (WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH - WEBP_DATA_URL_PREFIX.length) * 3 / 4,
);

function imageStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new Blob([Uint8Array.from(bytes)]).stream();
}

function signatureMediaType(bytes: Uint8Array): WorkshopSourceImageMediaType {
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

function isAnimatedPng(bytes: Uint8Array): boolean {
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

function inspectWebpChunks(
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

function inspectNormalizedWebp(
  bytes: Uint8Array,
  options: Readonly<{ lossless: boolean }>,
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
      { cause: error },
    );
  }
}

async function boundedBytes(
  stream: ReadableStream<Uint8Array>,
  maximumSize: number,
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

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    Uint8Array.from(bytes).buffer,
  );
  return Array.from(new Uint8Array(digest), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('');
}

function requireRasterInfo(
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

  const metadata = normalizedPrivateImageMetadataSchemaV2.parse({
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

async function verifyProviderDecode(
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

export async function verifyNormalizedPublicationImage(
  bytes: Uint8Array,
  rawExpected: NormalizedPrivateImageMetadata,
): Promise<void> {
  const expected = normalizedPrivateImageMetadataSchema.safeParse(rawExpected);
  if (!expected.success) verificationFailure(expected.error);
  if (
    bytes.byteLength !== expected.data.byteLength
    || await sha256(bytes) !== expected.data.sha256
  ) verificationFailure();

  try {
    if (signatureMediaType(bytes) !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE) {
      verificationFailure();
    }
    assertWorkshopWebpContainer(bytes, { lossless: true });
    await verifyProviderDecode(bytes, expected.data, WORKSHOP_RAW_IMAGE_MAX_BYTES);

    const lqipBytes = decodeBlurDataURL(expected.data.blurDataURL);
    const lqipInfo = inspectNormalizedWebp(lqipBytes, { lossless: false });
    if (
      lqipInfo.width > WORKSHOP_IMAGE_NORMALIZATION_PROFILE.lqip.maxEdge
      || lqipInfo.height > WORKSHOP_IMAGE_NORMALIZATION_PROFILE.lqip.maxEdge
    ) verificationFailure();
    await verifyProviderDecode(lqipBytes, lqipInfo, LQIP_MAX_BYTES);
  } catch (error) {
    if (error instanceof PublicationImageVerificationError) throw error;
    verificationFailure(error);
  }
}
