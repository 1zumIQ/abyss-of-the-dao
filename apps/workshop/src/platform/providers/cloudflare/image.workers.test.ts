import { Buffer } from 'node:buffer';

import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  WORKSHOP_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@/modules/assets/domain';

import { normalizeWorkshopImage } from './image-normalizer';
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

function losslessWebpFixture(width: number, height: number): Buffer {
  const fixture = Buffer.from(normalizedWebp);
  const dimensions = (width - 1) | ((height - 1) << 14);
  fixture.writeUInt32LE(dimensions, 21);
  return fixture;
}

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

function imagesBinding(
  outputs: readonly Uint8Array[],
  source: Readonly<{
    format: 'image/png' | 'image/webp';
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
  }>[] = [
    { width: 8, height: 10 },
    { width: 8, height: 10 },
  ],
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
});

describe('Cloudflare image normalization', () => {
  it('fully decodes both provider outputs before freezing their identity', async () => {
    const provider = imagesBinding([
      normalizedWebp,
      normalizedWebp,
      normalizedWebp,
      normalizedWebp,
    ]);
    Object.assign(env, { IMAGES: provider.binding });

    const normalized = await normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    });

    expect(normalized.metadata).toMatchObject({
      mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      width: 8,
      height: 10,
      byteLength: normalizedWebp.byteLength,
    });
    expect(normalized.bytes).toEqual(normalizedWebp);
    expect(provider.info).toHaveBeenCalledTimes(3);
    expect(provider.input).toHaveBeenCalledTimes(4);
    expect(provider.output).toHaveBeenCalledTimes(4);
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
    })).rejects.toMatchObject({ code: 'NORMALIZATION_FAILED' });
    expect(provider.transform).toHaveBeenCalledTimes(1);
    expect(provider.output).toHaveBeenCalledTimes(1);
  });

  it('accepts a complete source frame transposed by automatic orientation', async () => {
    const provider = imagesBinding([
      normalizedWebp,
      normalizedWebp,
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
      scaleDownRoundedWebp,
      projectedLqipWebp,
    ], {
      format: 'image/png',
      fileSize: sourcePng.byteLength,
      width: 8_191,
      height: 4_096,
    }, [
      { width: 4_096, height: 2_049 },
      { width: 10, height: 5 },
    ]);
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
    const provider = imagesBinding([providerWebp], {
      format: 'image/png',
      fileSize: sourcePng.byteLength,
      width: 8_191,
      height: 4_096,
    });
    Object.assign(env, { IMAGES: provider.binding });

    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({ code: 'NORMALIZATION_FAILED' });
    expect(provider.transform).toHaveBeenCalledTimes(1);
    expect(provider.output).toHaveBeenCalledTimes(1);
  });

  it('rejects an LQIP that does not preserve the normalized frame', async () => {
    const provider = imagesBinding([
      normalizedWebp,
      squareWebp,
      normalizedWebp,
      squareWebp,
    ], undefined, [
      { width: 8, height: 10 },
      { width: 10, height: 10 },
    ]);
    Object.assign(env, { IMAGES: provider.binding });

    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({ code: 'NORMALIZATION_FAILED' });
  });

  it('rejects lossy or provider-undecodable normalized output before freezing', async () => {
    const lossy = imagesBinding([lossyWebp]);
    Object.assign(env, { IMAGES: lossy.binding });
    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({ code: 'NORMALIZATION_FAILED' });

    const corrupt = imagesBinding([
      normalizedWebp,
      normalizedWebp,
      normalizedWebp,
      normalizedWebp,
    ]);
    corrupt.output.mockReset()
      .mockResolvedValueOnce(transformationResult(normalizedWebp))
      .mockResolvedValueOnce(transformationResult(normalizedWebp))
      .mockRejectedValueOnce(new Error('decode failed'));
    Object.assign(env, { IMAGES: corrupt.binding });
    await expect(normalizeWorkshopImage({
      bytes: sourcePng,
      declaredMediaType: 'image/png',
    })).rejects.toMatchObject({ code: 'NORMALIZATION_FAILED' });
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
  it('fully verifies bytes against the current normalized metadata contract', async () => {
    const provider = imagesBinding([normalizedWebp, normalizedWebp], {
      format: 'image/webp',
      fileSize: normalizedWebp.byteLength,
      width: 8,
      height: 10,
    });
    Object.assign(env, { IMAGES: provider.binding });

    await expect(verifyNormalizedPublicationImage(normalizedWebp, {
      normalizerVersion: WORKSHOP_IMAGE_NORMALIZER_VERSION,
      blobId: 'sha256:b0da7ccc30c87e0386b76a9dc9c10eecef541c7ac85864defeddfd8db5c21e84',
      sha256: 'b0da7ccc30c87e0386b76a9dc9c10eecef541c7ac85864defeddfd8db5c21e84',
      mimeType: 'image/webp',
      width: 8,
      height: 10,
      byteLength: normalizedWebp.byteLength,
      blurDataURL: `data:image/webp;base64,${normalizedWebp.toString('base64')}`,
    })).resolves.toBeUndefined();
    expect(provider.info).toHaveBeenCalledTimes(2);
    expect(provider.input).toHaveBeenCalledTimes(2);
    expect(provider.output).toHaveBeenCalledTimes(2);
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
    await expect(verifyNormalizedPublicationImage(lossyWebp, {
      normalizerVersion: WORKSHOP_IMAGE_NORMALIZER_VERSION,
      blobId: `sha256:${sha256}`,
      sha256,
      mimeType: 'image/webp',
      width: 8,
      height: 10,
      byteLength: lossyWebp.byteLength,
      blurDataURL: `data:image/webp;base64,${normalizedWebp.toString('base64')}`,
    })).rejects.toBeDefined();
  });
});
