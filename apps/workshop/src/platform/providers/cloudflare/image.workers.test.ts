import { Buffer } from 'node:buffer';

import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  WORKSHOP_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@/modules/assets/domain';

import {
  normalizeWorkshopImage,
  verifyNormalizedPublicationImage,
} from './image';

const sourcePng = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const normalizedWebp = Buffer.from(
  'UklGRlwAAABXRUJQVlA4IFAAAAAQAgCdASoIAAoAAkA4JQBOgMVfyZMQ51mAAP76kqALgUTW7cyTtS34M/0JtsqtW/GrBLoE2S+0atPYpIR9n8PZ4WPbpa+oDHvYM3z9DAgAAA==',
  'base64',
);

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
  const info = vi.fn<ImagesBinding['info']>()
    .mockResolvedValueOnce(source)
    // The old implementation remotely inspected the normalized output too.
    .mockResolvedValueOnce({
      format: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      fileSize: normalizedWebp.byteLength,
      width: 8,
      height: 10,
    });
  const input = vi.fn<ImagesBinding['input']>(() => transformer);
  return {
    binding: { info, input } as unknown as ImagesBinding,
    info,
    input,
    output,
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
  it('uses one source inspection and two complete provider outputs', async () => {
    const provider = imagesBinding([normalizedWebp, normalizedWebp]);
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
    expect(provider.info).toHaveBeenCalledOnce();
    expect(provider.input).toHaveBeenCalledTimes(2);
    expect(provider.output).toHaveBeenCalledTimes(2);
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
    const provider = imagesBinding([normalizedWebp, normalizedWebp], {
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
      blobId: 'sha256:43d47f59af89510017ac0189b1f7195c982b415425e878d710b8c80e9b68f059',
      sha256: '43d47f59af89510017ac0189b1f7195c982b415425e878d710b8c80e9b68f059',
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
});
