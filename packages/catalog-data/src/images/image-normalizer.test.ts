import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { LOSSLESS_IMAGE_NORMALIZER_PROFILE } from './image-normalizer-profile';
import { normalizeStaticWebp } from './image-normalizer';

describe('normalizeStaticWebp', () => {
  it('uses the caller-owned LQIP profile', async () => {
    const source = await sharp({
      create: {
        width: 12,
        height: 8,
        channels: 4,
        background: { r: 16, g: 32, b: 64, alpha: 0.5 },
      },
    }).png().toBuffer();
    const normalized = await normalizeStaticWebp(source, {
      image: LOSSLESS_IMAGE_NORMALIZER_PROFILE,
      lqip: {
        resize: {
          width: 3,
          height: 3,
          fit: 'inside',
          kernel: 'lanczos3',
          withoutEnlargement: true,
          fastShrinkOnLoad: true,
        },
        webp: { effort: 6, quality: 70 },
      },
      blurDataURLMaxLength: 2_048,
    }, {
      animated: true,
      failOn: 'warning',
      limitInputPixels: 1_000,
    });
    const lqip = Buffer.from(
      normalized.metadata.blurDataURL.split(',')[1] ?? '',
      'base64',
    );

    await expect(sharp(lqip).metadata()).resolves.toMatchObject({
      format: 'webp',
      width: 3,
      height: 2,
    });
  });
});
