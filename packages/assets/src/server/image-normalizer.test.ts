import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';
import sharp, { type Sharp } from 'sharp';

import { makeTestRunner } from '@daoyuan/effect-kit/testing';

import {
  WORKSHOP_IMAGE_LQIP_MAX_EDGE,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WorkshopImageError,
  type WorkshopSourceImageMediaType,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
} from '@daoyuan/domain/normalized-image';
import { WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION } from '@daoyuan/domain/dymod/contracts';
import { normalizeWorkshopImage } from './image-normalizer';
import { WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS } from './image-normalization-policy';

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
    const padded = Buffer.concat([Buffer.from([0]), source, Buffer.from([0])]);
    const first = await normalizeWorkshopImage({
      bytes: padded.subarray(1, -1),
      declaredMediaType: mediaType,
    });
    const second = await normalizeWorkshopImage({
      bytes: source,
      declaredMediaType: mediaType,
    });
    const metadata = await sharp(first.bytes, { animated: true }).metadata();
    const sha256 = createHash('sha256').update(first.bytes).digest('hex');

    expect(first.bytes.equals(second.bytes)).toBe(true);
    expect(first.metadata).toEqual({
      normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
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
    });
    const outputMetadata = await sharp(normalized.bytes).metadata();

    expect(outputMetadata.hasAlpha).toBe(true);
  });

  it('preserves decoded source pixels while keeping a real bounded LQIP', async () => {
    const source = await createImage('png', 32, 20);
    const sourcePixels = await sharp(source).ensureAlpha().raw().toBuffer();
    const normalized = await normalizeWorkshopImage({
      bytes: source,
      declaredMediaType: 'image/png',
    });
    const normalizedPixels = await sharp(normalized.bytes).ensureAlpha().raw().toBuffer();
    const lqip = Buffer.from(normalized.metadata.blurDataURL.split(',')[1] ?? '', 'base64');
    const lqipMetadata = await sharp(lqip).metadata();

    expect(normalized.metadata.normalizerVersion)
      .toBe(WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION);
    expect(normalizedPixels.equals(sourcePixels)).toBe(true);
    expect(lqipMetadata).toMatchObject({ format: 'webp' });
    expect(lqipMetadata.width).toBeLessThanOrEqual(WORKSHOP_IMAGE_LQIP_MAX_EDGE);
    expect(lqipMetadata.height).toBeLessThanOrEqual(WORKSHOP_IMAGE_LQIP_MAX_EDGE);
  });

  it('bounds oversized images while preserving their aspect ratio', async () => {
    const source = await createImage('png', 5_000, 10);
    const normalized = await normalizeWorkshopImage({
      bytes: source,
      declaredMediaType: 'image/png',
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
      }),
      'SOURCE_MEDIA_TYPE_MISMATCH',
    );
    await expectImageError(
      normalizeWorkshopImage({
        bytes: png,
        declaredMediaType: 'image/gif' as WorkshopSourceImageMediaType,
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
        }),
        'SOURCE_DECODE_FAILED',
      );
    },
  );

  it('charges metadata to the same deadline and stops before LQIP when the main transform expires', async () => {
    const bytes = await createImage('jpeg');
    const metadata = await sharp(bytes).metadata();
    const clock = makeTestRunner();
    let finishDecode!: () => void;
    const decode = new Promise<typeof metadata>((resolve) => { finishDecode = () => resolve(metadata); });
    let startTransform!: (pipeline: Sharp) => void;
    const transforming = new Promise<Sharp>((resolve) => { startTransform = resolve; });
    // Hold only the native operations. The real pipelines must be cancelled by the deadline.
    const prototype: Sharp = sharp.prototype;
    const inspect = vi.spyOn(prototype, 'metadata').mockReturnValueOnce(decode);
    const output = vi.spyOn(prototype, 'toBuffer').mockImplementationOnce(function (this: Sharp) {
      startTransform(this);
      return new Promise<never>(() => {});
    });
    try {
      const result = expect(normalizeWorkshopImage({
        bytes, declaredMediaType: 'image/jpeg',
      }, { runner: clock.runner, timeoutMs: 1_000 })).rejects.toMatchObject({
        code: 'NORMALIZATION_FAILED', phase: 'compute_deadline',
      });

      await clock.advance(600);
      finishDecode();
      const pipeline = await transforming;
      expect(await clock.nextWakeUp()).toBe(400);
      await clock.advance(399);
      expect(pipeline.destroyed).toBe(false);
      await clock.advance(1);
      await result;
      expect(pipeline.destroyed).toBe(true);
      expect(output).toHaveBeenCalledOnce();
    } finally {
      inspect.mockRestore();
      output.mockRestore();
      await clock.dispose();
    }
  });

  it('preserves caller cancellation and validates the fixed production budget', async () => {
    const source = await createImage('png');
    const controller = new AbortController();
    const reason = new DOMException('request closed', 'AbortError');
    controller.abort(reason);

    await expect(normalizeWorkshopImage({
      bytes: source,
      declaredMediaType: 'image/png',
    }, { signal: controller.signal })).rejects.toBe(reason);
    for (const timeoutMs of [0, 0.5, WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS + 1]) {
      await expect(normalizeWorkshopImage({
        bytes: source,
        declaredMediaType: 'image/png',
      }, { timeoutMs })).rejects.toBeInstanceOf(RangeError);
    }
  });

  it('rejects raw byte, source edge, and decoding violations', async () => {
    await expectImageError(
      normalizeWorkshopImage({
        bytes: Buffer.alloc(WORKSHOP_RAW_IMAGE_MAX_BYTES + 1),
        declaredMediaType: 'image/png',
      }),
      'SOURCE_SIZE_EXCEEDED',
    );

    const tooWide = await createImage('png', 8_193, 1);
    await expectImageError(
      normalizeWorkshopImage({
        bytes: tooWide,
        declaredMediaType: 'image/png',
      }),
      'SOURCE_EDGE_LIMIT_EXCEEDED',
    );

    await expectImageError(
      normalizeWorkshopImage({
        bytes: Buffer.from('not-an-image'),
        declaredMediaType: 'image/png',
      }),
      'SOURCE_DECODE_FAILED',
    );

    const completeJpeg = await createImage('jpeg', 100, 100);
    await expectImageError(
      normalizeWorkshopImage({
        bytes: completeJpeg.subarray(0, completeJpeg.byteLength - 20),
        declaredMediaType: 'image/jpeg',
      }),
      'NORMALIZATION_FAILED',
    );
  });
});
