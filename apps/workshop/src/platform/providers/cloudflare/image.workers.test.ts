import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';

import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION } from '@daoyuan/domain/dymod/contracts';
import {
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@daoyuan/domain/normalized-image';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import { WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS } from '@daoyuan/assets/server/image-normalization-policy';
import { WORKSHOP_RAW_IMAGE_MAX_BYTES, type NormalizedPrivateImageMetadataV1, type WorkshopSourceImageMediaType } from '@daoyuan/domain/assets';
import { createSanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import { normalizeWorkshopImage } from './image-normalizer';
import { LQIP_MAX_BYTES } from './image-primitives';
import { verifyNormalizedPublicationImage } from './publication-image-verifier';

const sourcePng = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const normalizedWebp = Buffer.from(
  'UklGRh4AAABXRUJQVlA4TBEAAAAvB0ACEAdQoIIUrICBiOh/AAA=',
  'base64',
);
const squareWebp = Buffer.from(
  'UklGRh4AAABXRUJQVlA4TBEAAAAvCUACEAdQkEIUqICBiOh/AAA=',
  'base64',
);
const lossyWebp = Buffer.from(
  'UklGRlwAAABXRUJQVlA4IFAAAAAQAgCdASoIAAoAAkA4JQBOgMVfyZMQ51mAAP76kqALgUTW7cyTtS34M/0JtsqtW/GrBLoE2S+0atPYpIR9n8PZ4WPbpa+oDHvYM3z9DAgAAA==',
  'base64',
);
const publicationMetadata = Object.freeze({
  normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
  blobId: 'sha256:b0da7ccc30c87e0386b76a9dc9c10eecef541c7ac85864defeddfd8db5c21e84',
  sha256: 'b0da7ccc30c87e0386b76a9dc9c10eecef541c7ac85864defeddfd8db5c21e84',
  mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  width: 8,
  height: 10,
  byteLength: normalizedWebp.byteLength,
  blurDataURL: `data:image/webp;base64,${normalizedWebp.toString('base64')}`,
});

function losslessWebpFixture(width: number, height: number): Buffer {
  const fixture = Buffer.from(normalizedWebp);
  const dimensions = (width - 1) | ((height - 1) << 14);
  fixture.writeUInt32LE(dimensions, 21);
  return fixture;
}

function riffChunk(fourCC: string, payload: Buffer): Buffer {
  const chunk = Buffer.alloc(8 + payload.byteLength + (payload.byteLength % 2));
  chunk.write(fourCC, 0, 'ascii');
  chunk.writeUInt32LE(payload.byteLength, 4);
  payload.copy(chunk, 8);
  return chunk;
}

function webpContainer(...chunks: readonly Buffer[]): Buffer {
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(4 + body.byteLength, 4);
  header.write('WEBP', 8, 'ascii');
  return Buffer.concat([header, body]);
}

const VP8X_XMP = 0x04;
const VP8X_EXIF = 0x08;

/** The VP8X header of the 8 × 10 `normalizedWebp` canvas. */
function vp8xChunk(flags: number): Buffer {
  const payload = Buffer.alloc(10);
  payload[0] = flags;
  payload.writeUIntLE(8 - 1, 4, 3);
  payload.writeUIntLE(10 - 1, 7, 3);
  return riffChunk('VP8X', payload);
}

const normalizedVp8l = normalizedWebp.subarray(12);
const strippedNormalizedWebp = webpContainer(vp8xChunk(0), normalizedVp8l);

function xmpChunk(length: number): Buffer {
  return riffChunk('XMP ', Buffer.alloc(length, ' '));
}

// Hosted Images writes EXIF and XMP after the image chunk, under its default
// `metadata=copyright` mode, for a JPEG source carrying both.
const hostedMetadataWebp = webpContainer(
  vp8xChunk(VP8X_EXIF | VP8X_XMP),
  normalizedVp8l,
  riffChunk('EXIF', Buffer.from('II*\0\x08\0\0\0\x01\0\x98\x82', 'latin1')),
  riffChunk('XMP ', Buffer.from('<x:xmpmeta xmlns:x="adobe:ns:meta/"/>')),
);

const scaleDownRoundedWebp = losslessWebpFixture(4_096, 2_049);
const scaleDownDistortedWebp = losslessWebpFixture(4_096, 2_050);
const scaleDownUndersizedWebp = losslessWebpFixture(4_094, 2_048);
const projectedLqipWebp = losslessWebpFixture(10, 5);

function transformationResult(bytes: Uint8Array): ImageTransformationResult {
  return {
    response: () => new Response(new Blob([Uint8Array.from(bytes)])),
    contentType: () => WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
    image: () => new Blob([Uint8Array.from(bytes)]).stream(),
  };
}

function failedTransformationResult(error: unknown): ImageTransformationResult {
  return {
    response: () => new Response(null, { status: 500 }),
    contentType: () => WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
    image: () => new ReadableStream({
      start(controller) {
        controller.error(error);
      },
    }),
  };
}

function imagesError(code: number): Error & Readonly<{ code: number }> {
  return Object.assign(new Error('private provider detail'), { code });
}

function imagesBinding(
  outputs: readonly Uint8Array[],
  source: Readonly<{
    format: WorkshopSourceImageMediaType;
    width: number;
    height: number;
    fileSize: number;
  }> = {
    format: 'image/png',
    fileSize: sourcePng.byteLength,
    width: 8,
    height: 10,
  },
  decoded: readonly Readonly<{
    width: number;
    height: number;
  }>[] = [],
) {
  const output = vi.fn<ImageTransformer['output']>();
  for (const bytes of outputs) {
    output.mockResolvedValueOnce(transformationResult(bytes));
  }
  const transformer: ImageTransformer = {
    transform: vi.fn(() => transformer),
    draw: vi.fn(() => transformer),
    output,
  };
  const info = vi.fn<ImagesBinding['info']>().mockResolvedValueOnce(source);
  for (const dimensions of decoded) {
    info.mockResolvedValueOnce({
      format: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      fileSize: normalizedWebp.byteLength,
      ...dimensions,
    });
  }
  const input = vi.fn<ImagesBinding['input']>(() => transformer);
  return {
    binding: { info, input } as unknown as ImagesBinding,
    info,
    input,
    output,
    transform: transformer.transform,
  };
}

function animatedWebp(): Uint8Array {
  const chunkPayload = Uint8Array.of(0, 0, 0, 0, 0, 0);
  const result = Buffer.alloc(normalizedWebp.byteLength + 8 + chunkPayload.byteLength);
  normalizedWebp.copy(result);
  result.writeUInt32LE(result.byteLength - 8, 4);
  result.write('ANIM', normalizedWebp.byteLength, 'ascii');
  result.writeUInt32LE(chunkPayload.byteLength, normalizedWebp.byteLength + 4);
  result.set(chunkPayload, normalizedWebp.byteLength + 8);
  return result;
}

afterEach(() => {
  delete (env as Partial<Cloudflare.Env>).IMAGES;
  installWorkshopFailureReporter(() => undefined);
});

const abcSha256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

it.each([
  ['a whole buffer', new TextEncoder().encode('abc')],
  ['an offset view', new TextEncoder().encode('xabcx').subarray(1, 4)],
] as const)('hashes exactly the image bytes of %s in the Worker runtime', async (_label, bytes) => {
  await expect(digestSha256Hex(bytes)).resolves.toBe(abcSha256);
});

/** Only the signature matters: the Images binding decodes the bytes. */
const sourceJpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]);
/** A PNG whose first chunk is the animation control chunk of APNG. */
const animatedPng = Buffer.concat([
  sourcePng, Buffer.from([0, 0, 0, 8]), Buffer.from('acTL', 'latin1'), Buffer.alloc(8 + 4),
]);

describe('Cloudflare image normalization', () => {
  it('describes a normalized JPEG by the bytes it returns', async () => {
    const provider = imagesBinding([normalizedWebp, normalizedWebp], {
      format: 'image/jpeg', fileSize: sourceJpeg.byteLength, width: 8, height: 10,
    });
    Object.assign(env, { IMAGES: provider.binding });

    await expect(normalizeWorkshopImage({ bytes: sourceJpeg, declaredMediaType: 'image/jpeg' }))
      .resolves.toEqual({ bytes: normalizedWebp, metadata: publicationMetadata });
  });

  it.each([
    ['an unsupported declared type', sourcePng, 'image/gif', 'SOURCE_MEDIA_TYPE_UNSUPPORTED'],
    ['a declared type its signature contradicts', sourcePng, 'image/jpeg', 'SOURCE_MEDIA_TYPE_MISMATCH'],
    ['a GIF declared as PNG', Buffer.from('GIF89a', 'latin1'), 'image/png', 'SOURCE_DECODE_FAILED'],
    ['a TIFF declared as PNG', Buffer.from('II*\0', 'latin1'), 'image/png', 'SOURCE_DECODE_FAILED'],
    ['too many bytes', new Uint8Array(WORKSHOP_RAW_IMAGE_MAX_BYTES + 1), 'image/png', 'SOURCE_SIZE_EXCEEDED'],
    ['an animated PNG', animatedPng, 'image/png', 'SOURCE_ANIMATION_NOT_ALLOWED'],
    ['an animated WebP', animatedWebp(), 'image/webp', 'SOURCE_ANIMATION_NOT_ALLOWED'],
  ])('refuses %s before the provider sees it', async (_label, bytes, declaredMediaType, code) => {
    const provider = imagesBinding([normalizedWebp, normalizedWebp]);
    Object.assign(env, { IMAGES: provider.binding });

    await expect(normalizeWorkshopImage({
      bytes, declaredMediaType: declaredMediaType as WorkshopSourceImageMediaType,
    })).rejects.toMatchObject({ code });
    expect(provider.info).not.toHaveBeenCalled();
    expect(provider.input).not.toHaveBeenCalled();
  });

  it.each([
    ['another format than its signature', { format: 'image/webp', width: 8, height: 10 }, 'SOURCE_MEDIA_TYPE_MISMATCH'],
    ['an edge over the limit', { format: 'image/png', width: 8_193, height: 1 }, 'SOURCE_EDGE_LIMIT_EXCEEDED'],
  ] as const)('refuses a source the provider reports with %s before transforming it', async (_label, source, code) => {
    const provider = imagesBinding([normalizedWebp, normalizedWebp], { ...source, fileSize: sourcePng.byteLength });
    Object.assign(env, { IMAGES: provider.binding });

    await expect(normalizeWorkshopImage({ bytes: sourcePng, declaredMediaType: 'image/png' }))
      .rejects.toMatchObject({ code });
    expect(provider.input).not.toHaveBeenCalled();
  });

  it.each([
    ['source inspection', 'info', 0],
    ['the transforms', 'output', 2],
  ] as const)('charges %s to the compute deadline', async (_label, slow, transforms) => {
    const clock = makeTestRunner();
    try {
      const provider = imagesBinding([normalizedWebp, normalizedWebp]);
      if (slow === 'info') {
        provider.info.mockReset().mockImplementationOnce(async () => {
          await clock.advance(1_001);
          return { format: 'image/png', fileSize: sourcePng.byteLength, width: 8, height: 10 };
        });
      } else {
        provider.output.mockReset().mockImplementation(async () => {
          await clock.advance(1_001);
          return transformationResult(normalizedWebp);
        });
      }
      Object.assign(env, { IMAGES: provider.binding });

      await expect(normalizeWorkshopImage(
        { bytes: sourcePng, declaredMediaType: 'image/png' },
        { runner: clock.runner, timeoutMs: 1_000 },
      )).rejects.toMatchObject({ code: 'NORMALIZATION_FAILED', phase: 'compute_deadline' });
      expect(provider.output).toHaveBeenCalledTimes(transforms);
    } finally {
      await clock.dispose();
    }
  });

  it('fails with the caller\'s abort reason and refuses a budget over the fixed one', async () => {
    const provider = imagesBinding([normalizedWebp, normalizedWebp]);
    Object.assign(env, { IMAGES: provider.binding });
    const input = { bytes: sourcePng, declaredMediaType: 'image/png' } as const;
    const reason = new DOMException('request closed', 'AbortError');

    await expect(normalizeWorkshopImage(input, { signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
    await expect(normalizeWorkshopImage(input, { timeoutMs: WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS + 1 }))
      .rejects.toBeInstanceOf(RangeError);
    expect(provider.info).not.toHaveBeenCalled();
  });

  it('derives the main image and LQIP directly from the source in parallel', async () => {
    const provider = imagesBinding([
      normalizedWebp,
      normalizedWebp,
    ]);
    let resolveMain!: (result: ImageTransformationResult) => void;
    const mainOutput = new Promise<ImageTransformationResult>((resolve) => {
      resolveMain = resolve;
    });
    let bothOutputsStarted!: () => void;
    const outputsStarted = new Promise<void>((resolve) => { bothOutputsStarted = resolve; });
    provider.output.mockReset()
      .mockReturnValueOnce(mainOutput)
      .mockImplementationOnce(() => {
        bothOutputsStarted();
        return Promise.resolve(transformationResult(normalizedWebp));
      });
    Object.assign(env, { IMAGES: provider.binding });

    const normalization = normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    });
    await outputsStarted;
    resolveMain(transformationResult(normalizedWebp));
    const normalized = await normalization;

    expect(normalized.metadata).toMatchObject({
      mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      width: 8,
      height: 10,
      byteLength: normalizedWebp.byteLength,
    });
    expect(normalized.bytes).toEqual(normalizedWebp);
    expect(provider.info).toHaveBeenCalledTimes(1);
    expect(provider.output).toHaveBeenCalledTimes(2);
    const transformInputs = await Promise.all(
      provider.input.mock.calls.map(async ([stream]) => (
        Buffer.from(await new Response(stream).arrayBuffer())
      )),
    );
    expect(transformInputs).toEqual([
      Buffer.from(sourcePng),
      Buffer.from(sourcePng),
    ]);
    expect(provider.transform).toHaveBeenNthCalledWith(1, {
      width: 4_096,
      height: 4_096,
      fit: 'scale-down',
    });
    expect(provider.transform).toHaveBeenNthCalledWith(2, {
      width: 10,
      height: 10,
      fit: 'scale-down',
    });
    expect(provider.output).toHaveBeenNthCalledWith(1, {
      format: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      quality: 100,
      anim: false,
    });
    expect(provider.output).toHaveBeenNthCalledWith(2, {
      format: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      quality: 70,
      anim: false,
    });
  });

  it('rejects a provider result that does not preserve the complete source frame', async () => {
    const provider = imagesBinding([
      normalizedWebp,
      normalizedWebp,
    ], {
      format: 'image/png',
      fileSize: sourcePng.byteLength,
      width: 16,
      height: 9,
    });
    Object.assign(env, { IMAGES: provider.binding });

    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({
      code: 'NORMALIZATION_FAILED',
      phase: 'main_frame_projection',
    });
    expect(provider.transform).toHaveBeenCalledTimes(2);
    expect(provider.output).toHaveBeenCalledTimes(2);
  });

  it('classifies source inspection and main transform provider failures', async () => {
    const invalidSource = imagesBinding([]);
    invalidSource.info.mockReset().mockRejectedValueOnce(imagesError(9412));
    Object.assign(env, { IMAGES: invalidSource.binding });
    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({
      code: 'SOURCE_DECODE_FAILED',
      phase: 'source_provider_info',
      reason: 'provider_invalid_input',
    });

    const oversizedSource = imagesBinding([]);
    oversizedSource.info.mockReset().mockRejectedValueOnce(imagesError(9413));
    Object.assign(env, { IMAGES: oversizedSource.binding });
    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({
      code: 'SOURCE_PIXEL_LIMIT_EXCEEDED',
      phase: 'source_provider_info',
      reason: 'provider_input_area_limit',
    });

    const inspectionFailure = imagesBinding([]);
    inspectionFailure.info.mockReset().mockRejectedValueOnce(
      new Error('private provider inspection detail'),
    );
    Object.assign(env, { IMAGES: inspectionFailure.binding });
    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({
      code: 'NORMALIZATION_PROVIDER_UNAVAILABLE',
      phase: 'source_provider_info',
      reason: 'provider_exception',
    });

    const transformFailure = imagesBinding([]);
    transformFailure.output
      .mockRejectedValueOnce(imagesError(9422))
      .mockResolvedValueOnce(transformationResult(normalizedWebp));
    Object.assign(env, { IMAGES: transformFailure.binding });
    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({
      code: 'NORMALIZATION_PROVIDER_UNAVAILABLE',
      phase: 'main_transform',
      reason: 'provider_usage_limit',
    });

    const bindingFailure = imagesBinding([]);
    bindingFailure.output
      .mockRejectedValueOnce(imagesError(9432))
      .mockResolvedValueOnce(transformationResult(normalizedWebp));
    Object.assign(env, { IMAGES: bindingFailure.binding });
    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({
      code: 'NORMALIZATION_PROVIDER_UNAVAILABLE',
      phase: 'main_transform',
      reason: 'provider_binding_unavailable',
    });

    const invalidTransformSource = imagesBinding([]);
    invalidTransformSource.output
      .mockRejectedValueOnce(imagesError(9412))
      .mockResolvedValueOnce(transformationResult(normalizedWebp));
    Object.assign(env, { IMAGES: invalidTransformSource.binding });
    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({
      code: 'SOURCE_DECODE_FAILED',
      phase: 'main_transform',
      reason: 'provider_invalid_input',
    });

    const streamFailure = imagesBinding([]);
    streamFailure.output
      .mockResolvedValueOnce(failedTransformationResult(
        new Error('private provider stream detail'),
      ))
      .mockResolvedValueOnce(transformationResult(normalizedWebp));
    Object.assign(env, { IMAGES: streamFailure.binding });
    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({
      code: 'NORMALIZATION_PROVIDER_UNAVAILABLE',
      phase: 'main_output_validation',
      reason: 'provider_exception',
    });
  });

  it('accepts a complete source frame transposed by automatic orientation', async () => {
    const provider = imagesBinding([
      normalizedWebp,
      normalizedWebp,
    ], {
      format: 'image/png',
      fileSize: sourcePng.byteLength,
      width: 10,
      height: 8,
    });
    Object.assign(env, { IMAGES: provider.binding });

    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).resolves.toMatchObject({
      metadata: { width: 8, height: 10 },
    });
  });

  it('accepts bounded scale-down rounding for the main image and its LQIP', async () => {
    const provider = imagesBinding([
      scaleDownRoundedWebp,
      projectedLqipWebp,
    ], {
      format: 'image/png',
      fileSize: sourcePng.byteLength,
      width: 8_191,
      height: 4_096,
    });
    Object.assign(env, { IMAGES: provider.binding });

    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).resolves.toMatchObject({
      metadata: { width: 4_096, height: 2_049 },
    });
  });

  it.each([
    ['distorts one axis beyond the rounding tolerance', scaleDownDistortedWebp],
    ['does not reach the maximum bounded edge', scaleDownUndersizedWebp],
  ])('rejects a provider scale-down that %s', async (_reason, providerWebp) => {
    const provider = imagesBinding([providerWebp, projectedLqipWebp], {
      format: 'image/png',
      fileSize: sourcePng.byteLength,
      width: 8_191,
      height: 4_096,
    });
    Object.assign(env, { IMAGES: provider.binding });

    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({
      code: 'NORMALIZATION_FAILED',
      phase: 'main_frame_projection',
    });
    expect(provider.transform).toHaveBeenCalledTimes(2);
    expect(provider.output).toHaveBeenCalledTimes(2);
  });

  it('rejects an LQIP that does not preserve the normalized frame', async () => {
    const provider = imagesBinding([
      normalizedWebp,
      squareWebp,
    ]);
    Object.assign(env, { IMAGES: provider.binding });

    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({
      code: 'NORMALIZATION_FAILED',
      phase: 'lqip_frame_projection',
    });
  });

  it('classifies an LQIP provider transform failure independently', async () => {
    const provider = imagesBinding([normalizedWebp]);
    provider.output.mockRejectedValueOnce(new Error('private LQIP transform detail'));
    Object.assign(env, { IMAGES: provider.binding });

    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({
      code: 'NORMALIZATION_PROVIDER_UNAVAILABLE',
      phase: 'lqip_transform',
      reason: 'provider_exception',
    });

    const invalidLqipTransform = imagesBinding([normalizedWebp]);
    invalidLqipTransform.output.mockRejectedValueOnce(imagesError(9412));
    Object.assign(env, { IMAGES: invalidLqipTransform.binding });
    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({
      code: 'SOURCE_DECODE_FAILED',
      phase: 'lqip_transform',
      reason: 'provider_invalid_input',
    });

    const oversizedLqip = imagesBinding([
      normalizedWebp,
      Buffer.alloc(100_000),
    ]);
    Object.assign(env, { IMAGES: oversizedLqip.binding });
    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({
      code: 'NORMALIZED_SIZE_EXCEEDED',
      phase: 'lqip_output_validation',
    });
  });

  it('removes the EXIF and XMP chunks that hosted Images keeps from the source', async () => {
    const provider = imagesBinding([hostedMetadataWebp, hostedMetadataWebp]);
    Object.assign(env, { IMAGES: provider.binding });

    const normalized = await normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    });

    expect(normalized.bytes).toEqual(strippedNormalizedWebp);
    expect(normalized.metadata).toMatchObject({
      sha256: createHash('sha256').update(strippedNormalizedWebp).digest('hex'),
      byteLength: strippedNormalizedWebp.byteLength,
      blurDataURL: `data:image/webp;base64,${strippedNormalizedWebp.toString('base64')}`,
    });
  });

  it('accepts a provider LQIP over its cap when the stripped bytes fit', async () => {
    const provider = imagesBinding([
      normalizedWebp,
      webpContainer(vp8xChunk(VP8X_XMP), normalizedVp8l, xmpChunk(LQIP_MAX_BYTES)),
    ]);
    Object.assign(env, { IMAGES: provider.binding });

    const normalized = await normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    });

    expect(normalized.metadata.blurDataURL).toBe(
      `data:image/webp;base64,${strippedNormalizedWebp.toString('base64')}`,
    );
  });

  it('rejects an LQIP whose stripped bytes still exceed its cap', async () => {
    const provider = imagesBinding([
      normalizedWebp,
      webpContainer(
        vp8xChunk(VP8X_XMP),
        riffChunk('VP8L', Buffer.alloc(LQIP_MAX_BYTES)),
        xmpChunk(16),
      ),
    ]);
    Object.assign(env, { IMAGES: provider.binding });

    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({
      code: 'NORMALIZED_SIZE_EXCEEDED',
      phase: 'lqip_output_validation',
    });
  });

  it('stops reading a provider response that no metadata strip could bring under its cap', async () => {
    const chunkSize = 1_024;
    // Cloudflare documents a 64 KB cap for each of EXIF and XMP.
    const documentedMetadataChunks = 2 * (8 + 64 * 1_024 + 1);
    let pulled = 0;
    const cancel = vi.fn();
    const provider = imagesBinding([normalizedWebp]);
    provider.output.mockResolvedValueOnce({
      ...transformationResult(normalizedWebp),
      image: () => new ReadableStream({
        pull(controller) {
          pulled += chunkSize;
          controller.enqueue(new Uint8Array(chunkSize));
        },
        cancel,
      }),
    });
    Object.assign(env, { IMAGES: provider.binding });

    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({
      code: 'NORMALIZED_SIZE_EXCEEDED',
      phase: 'lqip_output_validation',
    });
    expect(cancel).toHaveBeenCalledOnce();
    expect(pulled).toBeLessThanOrEqual(LQIP_MAX_BYTES + documentedMetadataChunks + 2 * chunkSize);
  });

  it('rejects a lossy normalized main image before freezing its identity', async () => {
    const lossy = imagesBinding([lossyWebp, normalizedWebp]);
    Object.assign(env, { IMAGES: lossy.binding });
    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({
      code: 'NORMALIZATION_FAILED',
      phase: 'main_output_validation',
      cause: { violation: 'lossy_payload', chunks: ['VP8'] },
    });
  });

  it('fails closed when the provider returns animated WebP bytes', async () => {
    const provider = imagesBinding([animatedWebp(), normalizedWebp]);
    Object.assign(env, { IMAGES: provider.binding });

    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({ code: 'NORMALIZATION_FAILED' });
  });

  it('keeps source WebP validation compatible while output validation stays strict', async () => {
    const sourceWithTrailingByte = Buffer.concat([
      normalizedWebp,
      Buffer.from([0]),
    ]);
    const provider = imagesBinding([
      normalizedWebp,
      normalizedWebp,
    ], {
      format: 'image/webp',
      fileSize: sourceWithTrailingByte.byteLength,
      width: 8,
      height: 10,
    });
    Object.assign(env, { IMAGES: provider.binding });

    await expect(normalizeWorkshopImage({
      bytes: sourceWithTrailingByte,
      declaredMediaType: 'image/webp',
    })).resolves.toMatchObject({
      metadata: { mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE },
    });
  });
});

describe('Cloudflare publication image verification', () => {
  // The publication reader checks the digest of these bytes before asking Images to decode them.
  const verified = (bytes: Buffer) => ({ bytes, sha256: createHash('sha256').update(bytes).digest('hex') });

  it('fully verifies bytes against the current normalized metadata contract', async () => {
    const provider = imagesBinding([normalizedWebp, normalizedWebp], {
      format: 'image/webp',
      fileSize: normalizedWebp.byteLength,
      width: 8,
      height: 10,
    }, [
      { width: 8, height: 10 },
      { width: 8, height: 10 },
    ]);
    Object.assign(env, { IMAGES: provider.binding });

    await expect(verifyNormalizedPublicationImage(verified(normalizedWebp), publicationMetadata))
      .resolves.toBeUndefined();
    // One info and one forced full decode each for the main image and its LQIP.
    expect(provider.info).toHaveBeenCalledTimes(2);
    expect(provider.input).toHaveBeenCalledTimes(2);
    expect(provider.output).toHaveBeenCalledTimes(2);
  });

  it('reports a main image provider failure without its raw provider detail', async () => {
    const reports: SanitizedWorkshopFailure[] = [];
    installWorkshopFailureReporter((error, context) => {
      const report = createSanitizedWorkshopFailure(
        error,
        'cloudflare-worker',
        context,
        'test',
      );
      if (report) reports.push(report);
      return report;
    });
    const provider = imagesBinding([], {
      format: 'image/webp',
      fileSize: normalizedWebp.byteLength,
      width: 8,
      height: 10,
    });
    provider.output.mockRejectedValueOnce(imagesError(9516));
    Object.assign(env, { IMAGES: provider.binding });

    await expect(verifyNormalizedPublicationImage(
      verified(normalizedWebp),
      publicationMetadata,
    )).rejects.toMatchObject({
      code: 'PUBLICATION_IMAGE_PROVIDER_FAILED',
      phase: 'main_output',
      reason: 'provider_internal_error',
    });
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      operation: 'verify_publication_image',
      error: {
        code: 'PUBLICATION_IMAGE_PROVIDER_FAILED',
        phase: 'main_output',
        reason: 'provider_internal_error',
      },
    });
    expect(JSON.stringify(reports)).not.toContain('private provider detail');
  });

  it('identifies a provider failure while reading the low-quality image', async () => {
    const provider = imagesBinding([normalizedWebp], {
      format: 'image/webp',
      fileSize: normalizedWebp.byteLength,
      width: 8,
      height: 10,
    });
    provider.info.mockRejectedValueOnce(imagesError(9432));
    Object.assign(env, { IMAGES: provider.binding });

    await expect(verifyNormalizedPublicationImage(
      verified(normalizedWebp),
      publicationMetadata,
    )).rejects.toMatchObject({
      code: 'PUBLICATION_IMAGE_PROVIDER_FAILED',
      phase: 'lqip_info',
      reason: 'provider_binding_unavailable',
    });
  });

  it('classifies cumulative oversized provider output and cancels its stream', async () => {
    const cancel = vi.fn();
    const provider = imagesBinding([normalizedWebp], {
      format: 'image/webp',
      fileSize: normalizedWebp.byteLength,
      width: 8,
      height: 10,
    }, [{ width: 8, height: 10 }]);
    provider.output.mockResolvedValueOnce({
      ...transformationResult(normalizedWebp),
      image: () => new ReadableStream({
        pull(controller) {
          controller.enqueue(new Uint8Array(1_024));
        },
        cancel,
      }),
    });
    Object.assign(env, { IMAGES: provider.binding });

    await expect(verifyNormalizedPublicationImage(
      verified(normalizedWebp),
      publicationMetadata,
    )).rejects.toMatchObject({
      code: 'PUBLICATION_IMAGE_PROVIDER_FAILED',
      phase: 'lqip_stream',
      reason: 'provider_output_limit',
    });
    expect(cancel).toHaveBeenCalledOnce();
  });

  /** Metadata whose hash identity matches the given bytes. */
  function identityOf(bytes: Buffer) {
    const { sha256: digest } = verified(bytes);
    return { ...publicationMetadata, blobId: `sha256:${digest}`, sha256: digest, byteLength: bytes.byteLength };
  }
  const corrupt = Buffer.from('not a webp');
  const { blurDataURL: _blurDataURL, ...withoutLqip } = publicationMetadata;

  it.each<[string, Buffer, unknown, string]>([
    ['bytes of another hash', squareWebp, { ...publicationMetadata, byteLength: squareWebp.byteLength }, 'digest_mismatch'],
    ['drifted dimensions', normalizedWebp, { ...publicationMetadata, width: 9 }, 'dimensions_mismatch'],
    ['corrupt bytes whose metadata agrees with itself', corrupt, identityOf(corrupt), 'image_malformed'],
    ['an animated image', Buffer.from(animatedWebp()), identityOf(Buffer.from(animatedWebp())), 'image_malformed'],
    ['metadata without an LQIP', normalizedWebp, withoutLqip, 'metadata_invalid'],
    ['a metadata field outside the contract', normalizedWebp, { ...publicationMetadata, legacyField: true }, 'metadata_invalid'],
  ])('rejects %s before the provider sees it', async (_label, bytes, metadata, reason) => {
    const provider = imagesBinding([normalizedWebp, normalizedWebp]);
    Object.assign(env, { IMAGES: provider.binding });

    await expect(verifyNormalizedPublicationImage(verified(bytes), metadata as NormalizedPrivateImageMetadataV1))
      .rejects.toMatchObject({ code: 'PUBLICATION_IMAGE_INTEGRITY_FAILED', reason });
    expect(provider.info).not.toHaveBeenCalled();
  });

  it.each([
    ['corrupt', 'data:image/webp;base64,AAAA', 'lqip_malformed'],
    ['larger than its edge limit', `data:image/webp;base64,${losslessWebpFixture(11, 10).toString('base64')}`, 'lqip_dimensions_invalid'],
  ])('rejects an LQIP that is %s', async (_label, blurDataURL, reason) => {
    const provider = imagesBinding([normalizedWebp], {
      format: 'image/webp', fileSize: normalizedWebp.byteLength, width: 8, height: 10,
    });
    Object.assign(env, { IMAGES: provider.binding });

    await expect(verifyNormalizedPublicationImage(verified(normalizedWebp), { ...publicationMetadata, blurDataURL }))
      .rejects.toMatchObject({ code: 'PUBLICATION_IMAGE_INTEGRITY_FAILED', reason });
    expect(provider.info).toHaveBeenCalledOnce();
  });

  it('rejects a fully decodable lossy main image', async () => {
    const provider = imagesBinding([], {
      format: 'image/webp',
      fileSize: lossyWebp.byteLength,
      width: 8,
      height: 10,
    });
    Object.assign(env, { IMAGES: provider.binding });
    const sha256 = '43d47f59af89510017ac0189b1f7195c982b415425e878d710b8c80e9b68f059';
    await expect(verifyNormalizedPublicationImage(verified(lossyWebp), {
      normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
      blobId: `sha256:${sha256}`,
      sha256,
      mimeType: 'image/webp',
      width: 8,
      height: 10,
      byteLength: lossyWebp.byteLength,
      blurDataURL: `data:image/webp;base64,${normalizedWebp.toString('base64')}`,
    })).rejects.toMatchObject({ code: 'PUBLICATION_IMAGE_INTEGRITY_FAILED' });
  });
});
