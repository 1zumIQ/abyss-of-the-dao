import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { describe, expect, it, jest } from '@jest/globals';
import {
  buildImageAssetKey,
  buildImageAssetUrl,
  calculateGalleryCoverCrop,
  createImageAssetManifest,
  createVariantConfigFingerprint,
  selectHashPrefix,
  syncImageAssets,
  transformImageVariants,
  type SourceImageEntry,
} from './sync-r2-images';

async function makePng(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 96, g: 128, b: 192, alpha: 1 },
    },
  }).png().toBuffer();
}

describe('R2 image asset naming', () => {
  it('builds the requested R2 key and URL-encodes the public URL path', () => {
    const key = buildImageAssetKey({
      name: '苏千媚',
      variant: 'thumb',
      hash: '91b72d',
      ext: 'webp',
    });

    expect(key).toBe('characters/images/苏千媚.thumb.91b72d.webp');
    expect(buildImageAssetUrl('https://cdn.daoyuan.mayuworld.com', key)).toBe(
      'https://cdn.daoyuan.mayuworld.com/characters/images/%E8%8B%8F%E5%8D%83%E5%AA%9A.thumb.91b72d.webp',
    );
  });

  it('extends hash prefixes only when a key collision exists', () => {
    const fullHash = 'a13f9c77889900112233445566778899';

    expect(selectHashPrefix(fullHash, () => false)).toBe('a13f9c');
    expect(selectHashPrefix(fullHash, (prefix) => prefix === 'a13f9c')).toBe('a13f9c7788');
  });

  it('fingerprints variant config changes deterministically', () => {
    expect(createVariantConfigFingerprint()).toMatch(/^[a-f0-9]{16}$/);
    expect(createVariantConfigFingerprint()).toBe(createVariantConfigFingerprint());
  });
});

describe('gallery thumbnail transforms', () => {
  it.each([
    ['2:3 portrait', 80, 120, { left: 0, top: 0, width: 80, height: 120 }],
    ['square', 120, 120, { left: 20, top: 0, width: 80, height: 120 }],
    ['wide landscape', 180, 120, { left: 50, top: 0, width: 80, height: 120 }],
    ['narrow portrait', 70, 120, { left: 0, top: 8, width: 70, height: 105 }],
  ])('calculates the centered cover crop for %s images', (_label, width, height, expected) => {
    expect(calculateGalleryCoverCrop(width, height)).toEqual(expected);
  });

  it('creates lossless full portraits and gallery-matched 2:3 thumbnails', async () => {
    const source = await makePng(120, 120);
    const variants = await transformImageVariants(source, {
      thumb: { width: 40, height: 60 },
    });

    expect(variants.portrait.info).toMatchObject({
      format: 'webp',
      width: 120,
      height: 120,
    });
    expect(variants.thumb.info).toMatchObject({
      format: 'webp',
      width: 40,
      height: 60,
    });
  });
});

describe('incremental R2 image sync', () => {
  it('uploads changed variants and records the manifest metadata', async () => {
    const source = await makePng(16, 24);
    const sourceHash = createHash('sha256').update(source).digest('hex');
    const uploads: Array<{ key: string; bytes: Buffer; contentType: string; cacheControl: string }> = [];
    const entries: SourceImageEntry[] = [{
      version: 'v51',
      name: '林若悠',
      sourceUrl: 'https://example.test/lin.png',
    }];

    const manifest = await syncImageAssets({
      entries,
      manifest: createImageAssetManifest(),
      fetchImage: async () => source,
      uploadObject: async (upload) => {
        uploads.push(upload);
      },
    });

    const record = manifest.entries['https://example.test/lin.png'];
    expect(record.sourceUrl).toBe('https://example.test/lin.png');
    expect(record.sourceHash).toBe(sourceHash);
    expect(record.variants.portrait.key).toMatch(/^characters\/images\/林若悠\.portrait\.[a-f0-9]{6}\.webp$/);
    expect(record.variants.thumb.key).toMatch(/^characters\/images\/林若悠\.thumb\.[a-f0-9]{6}\.webp$/);
    expect(record.variants.thumb.width / record.variants.thumb.height).toBeCloseTo(2 / 3, 5);
    expect(uploads).toHaveLength(2);
    expect(uploads.every((upload) => upload.contentType === 'image/webp')).toBe(true);
    expect(uploads.every((upload) => upload.cacheControl === 'public, max-age=31536000, immutable')).toBe(true);
  });

  it('skips unchanged entries unless forced', async () => {
    const source = await makePng(16, 24);
    const initial = await syncImageAssets({
      entries: [{ version: 'v51', name: '林若悠', sourceUrl: 'https://example.test/lin.png' }],
      manifest: createImageAssetManifest(),
      fetchImage: async () => source,
      uploadObject: async () => undefined,
    });
    const uploadObject = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);

    const next = await syncImageAssets({
      entries: [{ version: 'v51', name: '林若悠', sourceUrl: 'https://example.test/lin.png' }],
      manifest: initial,
      fetchImage: async () => source,
      uploadObject,
    });

    expect(next.entries['https://example.test/lin.png']).toEqual(initial.entries['https://example.test/lin.png']);
    expect(uploadObject).not.toHaveBeenCalled();
  });

  it('extends the key hash when a same character variant collides with a prior output', async () => {
    const source = await makePng(16, 24);
    const initial = await syncImageAssets({
      entries: [{ version: 'v51', name: '林若悠', sourceUrl: 'https://example.test/lin.png' }],
      manifest: createImageAssetManifest(),
      fetchImage: async () => source,
      uploadObject: async () => undefined,
    });
    const previous = initial.entries['https://example.test/lin.png'];
    const manifest = {
      ...initial,
      entries: {
        'https://example.test/lin.png': {
          ...previous,
          variants: {
            ...previous.variants,
            portrait: {
              ...previous.variants.portrait,
              outputHash: '0'.repeat(64),
            },
          },
        },
      },
    };

    const next = await syncImageAssets({
      entries: [{ version: 'v51', name: '林若悠', sourceUrl: 'https://example.test/lin.png' }],
      manifest,
      force: true,
      fetchImage: async () => source,
      uploadObject: async () => undefined,
    });

    expect(next.entries['https://example.test/lin.png'].variants.portrait.hash).toHaveLength(10);
    expect(next.entries['https://example.test/lin.png'].variants.thumb.hash).toHaveLength(6);
  });
});
