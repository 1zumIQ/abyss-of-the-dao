import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';
import sharp from 'sharp';

import {
  WORKSHOP_COVER_IMAGE_NORMALIZER_OPTIONS,
  WORKSHOP_COVER_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_IMAGE_LQIP_MAX_EDGE,
  WORKSHOP_IMAGE_LQIP_OPTIONS,
  WORKSHOP_ASSET_IMAGE_NORMALIZER_OPTIONS,
  WORKSHOP_ASSET_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WorkshopImageError,
  type WorkshopSourceImageMediaType,
} from '@/modules/assets/domain';
import {
  normalizeWorkshopImage,
  WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS,
} from './image-normalizer';

async function createImage(
  format: 'jpeg' | 'png' | 'webp',
  width = 6,
  height = 4,
): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 16, g: 32, b: 64, alpha: 0.5 },
    },
  })[format]().toBuffer();
}

async function expectImageError(
  operation: Promise<unknown>,
  code: WorkshopImageError['code'],
): Promise<void> {
  await expect(operation).rejects.toMatchObject({
    name: 'WorkshopImageError',
    code,
  });
}

describe('normalizeWorkshopImage', () => {
  it.each([
    ['jpeg', 'image/jpeg'],
    ['png', 'image/png'],
    ['webp', 'image/webp'],
  ] as const)('fully normalizes static %s to deterministic WebP', async (format, mediaType) => {
    const source = await createImage(format);
    const first = await normalizeWorkshopImage({
      bytes: source,
      declaredMediaType: mediaType,
      purpose: 'asset',
    });
    const second = await normalizeWorkshopImage({
      bytes: source,
      declaredMediaType: mediaType,
      purpose: 'asset',
    });
    const metadata = await sharp(first.bytes, { animated: true }).metadata();
    const sha256 = createHash('sha256').update(first.bytes).digest('hex');

    expect(first.bytes.equals(second.bytes)).toBe(true);
    expect(first.metadata).toEqual({
      normalizerVersion: WORKSHOP_ASSET_IMAGE_NORMALIZER_VERSION,
      blobId: `sha256:${sha256}`,
      sha256,
      mimeType: 'image/webp',
      width: 6,
      height: 4,
      byteLength: first.bytes.byteLength,
      blurDataURL: expect.stringMatching(/^data:image\/webp;base64,/u),
    });
    const lqip = Buffer.from(first.metadata.blurDataURL.split(',')[1] ?? '', 'base64');
    await expect(sharp(lqip).metadata()).resolves.toMatchObject({
      format: 'webp',
      width: 6,
      height: 4,
    });
    expect(metadata).toMatchObject({ format: 'webp', width: 6, height: 4 });
    expect(metadata.pages ?? 1).toBe(1);
    expect(metadata.exif).toBeUndefined();
    expect(metadata.xmp).toBeUndefined();
  });

  it('auto-orients before resizing and never enlarges', async () => {
    const orientedJpeg = await sharp({
      create: {
        width: 2,
        height: 3,
        channels: 3,
        background: { r: 255, g: 0, b: 0 },
      },
    })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();

    const normalized = await normalizeWorkshopImage({
      bytes: orientedJpeg,
      declaredMediaType: 'image/jpeg',
      purpose: 'asset',
    });
    const outputMetadata = await sharp(normalized.bytes).metadata();

    expect(normalized.metadata).toMatchObject({ width: 3, height: 2 });
    expect(outputMetadata.exif).toBeUndefined();
    expect(outputMetadata.orientation).toBeUndefined();
  });

  it('preserves the source alpha channel in normalized WebP bytes', async () => {
    const transparentPng = await createImage('png');
    const normalized = await normalizeWorkshopImage({
      bytes: transparentPng,
      declaredMediaType: 'image/png',
      purpose: 'asset',
    });
    const outputMetadata = await sharp(normalized.bytes).metadata();

    expect(outputMetadata.hasAlpha).toBe(true);
  });

  it('uses lossless WebP encoding without changing decoded source pixels', async () => {
    const source = await createImage('png', 7, 5);
    const sourcePixels = await sharp(source).ensureAlpha().raw().toBuffer();
    const normalized = await normalizeWorkshopImage({
      bytes: source,
      declaredMediaType: 'image/png',
      purpose: 'asset',
    });
    const normalizedPixels = await sharp(normalized.bytes).ensureAlpha().raw().toBuffer();

    expect(WORKSHOP_ASSET_IMAGE_NORMALIZER_OPTIONS.webp).toEqual({
      effort: 6,
      lossless: true,
    });
    expect(normalizedPixels.equals(sourcePixels)).toBe(true);
  });

  it('uses the dedicated lossy cover profile while keeping a real bounded LQIP', async () => {
    const source = await createImage('png', 32, 20);
    const sourcePixels = await sharp(source).ensureAlpha().raw().toBuffer();
    const normalized = await normalizeWorkshopImage({
      bytes: source,
      declaredMediaType: 'image/png',
      purpose: 'cover',
    });
    const normalizedPixels = await sharp(normalized.bytes).ensureAlpha().raw().toBuffer();
    const lqip = Buffer.from(normalized.metadata.blurDataURL.split(',')[1] ?? '', 'base64');
    const lqipMetadata = await sharp(lqip).metadata();

    expect(WORKSHOP_COVER_IMAGE_NORMALIZER_OPTIONS.webp).toEqual({
      effort: 6,
      quality: 90,
    });
    expect(WORKSHOP_IMAGE_LQIP_OPTIONS.webp).toEqual({
      effort: 6,
      quality: 70,
    });
    expect(normalized.metadata.normalizerVersion)
      .toBe(WORKSHOP_COVER_IMAGE_NORMALIZER_VERSION);
    expect(normalizedPixels.equals(sourcePixels)).toBe(false);
    expect(lqipMetadata).toMatchObject({ format: 'webp' });
    expect(lqipMetadata.width).toBeLessThanOrEqual(WORKSHOP_IMAGE_LQIP_MAX_EDGE);
    expect(lqipMetadata.height).toBeLessThanOrEqual(WORKSHOP_IMAGE_LQIP_MAX_EDGE);
  });

  it('uses a fixed inside resize configuration for oversized input', async () => {
    const source = await createImage('png', 5_000, 10);
    const normalized = await normalizeWorkshopImage({
      bytes: source,
      declaredMediaType: 'image/png',
      purpose: 'asset',
    });

    expect(WORKSHOP_ASSET_IMAGE_NORMALIZER_OPTIONS.resize).toEqual({
      width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
      height: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
      fit: 'inside',
      kernel: 'lanczos3',
      withoutEnlargement: true,
      fastShrinkOnLoad: true,
    });
    expect(normalized.metadata.width).toBe(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE);
    expect(normalized.metadata.height).toBe(8);
  });

  it('rejects source type mismatches and unsupported declarations', async () => {
    const png = await createImage('png');

    await expectImageError(
      normalizeWorkshopImage({
        bytes: png,
        declaredMediaType: 'image/jpeg',
        purpose: 'asset',
      }),
      'SOURCE_MEDIA_TYPE_MISMATCH',
    );
    await expectImageError(
      normalizeWorkshopImage({
        bytes: png,
        declaredMediaType: 'image/gif' as WorkshopSourceImageMediaType,
        purpose: 'asset',
      }),
      'SOURCE_MEDIA_TYPE_UNSUPPORTED',
    );
  });

  it('rejects animated WebP before producing draft bytes', async () => {
    const rawFrames = Buffer.alloc(2 * 4 * 4, 255);
    rawFrames.fill(0, 0, rawFrames.byteLength / 2);
    for (let offset = 3; offset < rawFrames.byteLength / 2; offset += 4) {
      rawFrames[offset] = 255;
    }
    const animatedWebp = await sharp(rawFrames, {
      raw: { width: 2, height: 4, pageHeight: 2, channels: 4 },
      animated: true,
    })
      .webp({ loop: 0, delay: [100, 100] })
      .toBuffer();

    await expectImageError(
      normalizeWorkshopImage({
        bytes: animatedWebp,
        declaredMediaType: 'image/webp',
        purpose: 'asset',
      }),
      'SOURCE_ANIMATION_NOT_ALLOWED',
    );
  });

  it.each(['gif', 'tiff'] as const)(
    'rejects an unsupported %s container even when it is declared as PNG',
    async (format) => {
      const source = await sharp({
        create: {
          width: 2,
          height: 2,
          channels: 3,
          background: { r: 16, g: 32, b: 64 },
        },
      })[format]().toBuffer();

      await expectImageError(
        normalizeWorkshopImage({
          bytes: source,
          declaredMediaType: 'image/png',
          purpose: 'asset',
        }),
        'SOURCE_DECODE_FAILED',
      );
    },
  );

  it('uses one total deadline across metadata, main output, and LQIP compute', async () => {
    const source = await createImage('jpeg', 6_000, 5_000);
    const startedAt = performance.now();

    await expectImageError(
      normalizeWorkshopImage({
        bytes: source,
        declaredMediaType: 'image/jpeg',
        purpose: 'asset',
      }, { timeoutMs: 1 }),
      'NORMALIZATION_FAILED',
    );
    expect(performance.now() - startedAt).toBeLessThan(5_000);
  }, 15_000);

  it('preserves caller cancellation and validates the fixed production budget', async () => {
    const source = await createImage('png');
    const controller = new AbortController();
    const reason = new DOMException('request closed', 'AbortError');
    controller.abort(reason);

    await expect(normalizeWorkshopImage({
      bytes: source,
      declaredMediaType: 'image/png',
      purpose: 'asset',
    }, { signal: controller.signal })).rejects.toBe(reason);
    await expect(normalizeWorkshopImage({
      bytes: source,
      declaredMediaType: 'image/png',
      purpose: 'asset',
    }, {
      timeoutMs: WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS + 1,
    })).rejects.toBeInstanceOf(RangeError);
  });

  it('rejects raw byte, source edge, and decoding violations', async () => {
    await expectImageError(
      normalizeWorkshopImage({
        bytes: Buffer.alloc(WORKSHOP_RAW_IMAGE_MAX_BYTES + 1),
        declaredMediaType: 'image/png',
        purpose: 'asset',
      }),
      'SOURCE_SIZE_EXCEEDED',
    );

    const tooWide = await createImage('png', 8_193, 1);
    await expectImageError(
      normalizeWorkshopImage({
        bytes: tooWide,
        declaredMediaType: 'image/png',
        purpose: 'asset',
      }),
      'SOURCE_EDGE_LIMIT_EXCEEDED',
    );

    await expectImageError(
      normalizeWorkshopImage({
        bytes: Buffer.from('not-an-image'),
        declaredMediaType: 'image/png',
        purpose: 'asset',
      }),
      'SOURCE_DECODE_FAILED',
    );

    const completeJpeg = await createImage('jpeg', 100, 100);
    await expectImageError(
      normalizeWorkshopImage({
        bytes: completeJpeg.subarray(0, completeJpeg.byteLength - 20),
        declaredMediaType: 'image/jpeg',
        purpose: 'asset',
      }),
      'NORMALIZATION_FAILED',
    );
  }, 15_000);
});
