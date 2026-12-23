import { createHash } from 'node:crypto';

import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';

import {
  IMAGE_ASSET_MANIFEST_SCHEMA_VERSION,
  createImageAssetManifest,
  createImageProfileFingerprint,
  decodeImageAssetManifest,
  encodeImageAssetManifest,
  type ImageAssetManifest,
  type ImageAssetManifestEntry,
} from './image-manifest';
import {
  buildImageAssetKey,
  groupEntriesBySourceUrl,
  readSourceImageEntries,
  selectHashPrefix,
  syncImageAssetsWithSummary,
  transformImageVariants,
  type ImageAssetUpload,
  type SourceImageEntry,
} from './sync-r2-images';
import { DAOYUAN_CDN_ORIGIN } from './image-providers/daoyuan-cdn';
import { runPromise } from '@daoyuan/effect-kit/run';

const sourceUrl = 'https://example.com/lin.png';
const generatedAt = '2026-07-28T00:00:00.000Z';

async function sourceImage(): Promise<Buffer> {
  const width = 24;
  const height = 36;
  const pixels = Buffer.alloc(width * height * 4);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    const offset = pixel * 4;
    pixels[offset] = pixel % 251;
    pixels[offset + 1] = (pixel * 3) % 253;
    pixels[offset + 2] = (pixel * 7) % 255;
    pixels[offset + 3] = 255;
  }
  return sharp(pixels, {
    raw: { width, height, channels: 4 },
  }).png().toBuffer();
}

function sourceEntry(overrides: Partial<SourceImageEntry> = {}): SourceImageEntry {
  return {
    entityType: 'character',
    version: 'v53',
    name: '林若悠',
    index: 0,
    sourceUrl,
    url: sourceUrl,
    theme: 'default',
    tags: [],
    ...overrides,
  };
}

function manifestEntry(
  url: string,
  usage = sourceEntry({ sourceUrl: url }),
): ImageAssetManifestEntry {
  const profileFingerprint = createImageProfileFingerprint();
  const outputHash = 'a'.repeat(64);
  return {
    sourceUrl: url,
    sourceHash: 'b'.repeat(64),
    profileFingerprint,
    usages: [{
      version: usage.version,
      name: usage.name,
      index: usage.index,
    }],
    variants: {
      image: {
        key: buildImageAssetKey({
          name: usage.name,
          variant: 'image',
          outputHash,
        }),
        url: 'https://cdn.example/lin.image.aaaaaaaaaa.webp',
        outputHash,
        width: 24,
        height: 36,
        bytes: 100,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
      og: {
        key: buildImageAssetKey({
          name: usage.name,
          variant: 'og',
          outputHash,
        }),
        url: 'https://cdn.example/lin.og.aaaaaaaaaa.jpg',
        outputHash,
        width: 512,
        height: 768,
        bytes: 50,
      },
    },
  };
}

type SyncOptions = Parameters<typeof syncImageAssetsWithSummary>[0];

/** The next manifest of a sync that must succeed for every source. */
async function sync(options: Omit<SyncOptions, 'cdnBaseUrl' | 'log'> & Partial<SyncOptions>): Promise<ImageAssetManifest> {
  const { manifest, summary } = await syncImageAssetsWithSummary({
    cdnBaseUrl: 'https://assets.daoyuan.invalid',
    log: () => undefined,
    ...options,
  });
  if (!manifest) throw new Error(summary.failures.join('\n'));
  return manifest;
}

async function managedReuseFixture() {
  const source = await sourceImage();
  const outputs = await runPromise(transformImageVariants(source));
  const upstreamUsage = sourceEntry({ version: 'v52' });
  const manifest = await sync({
    entries: [upstreamUsage],
    manifest: createImageAssetManifest(),
    cdnBaseUrl: DAOYUAN_CDN_ORIGIN,
    now: () => new Date(generatedAt),
    fetchImage: async () => source,
    fetchExistingObject: async () => undefined,
    uploadObject: async () => undefined,
  });
  const upstreamAsset = manifest.entries[sourceUrl];
  if (!upstreamAsset) throw new Error('Expected managed reuse fixture asset');
  return {
    manifest,
    outputs,
    upstreamAsset,
    managedUsage: sourceEntry({ sourceUrl: upstreamAsset.variants.image.url }),
  };
}

describe('Image Manifest current schema', () => {
  it('round-trips current data and rejects the v5 representation', () => {
    const manifest = createImageAssetManifest(new Date(generatedAt));
    const encoded = encodeImageAssetManifest(manifest);
    const first = manifestEntry('https://example.com/default.png');
    const second = manifestEntry(
      'https://example.com/special.png',
      sourceEntry({ sourceUrl: 'https://example.com/special.png', index: 1 }),
    );
    const legacyV5 = {
      schemaVersion: 5,
      data: {
        generatedAt,
        profileFingerprint: createImageProfileFingerprint(),
        entries: {
          [first.sourceUrl]: {
            ...first,
            usages: [{
              version: 'v53', name: '林若悠', portraitType: 'default', index: 0,
            }],
          },
          [second.sourceUrl]: {
            ...second,
            usages: [{
              version: 'v53', name: '林若悠', portraitType: 'special', index: 0,
            }],
          },
        },
      },
    };

    expect(encoded.schemaVersion).toBe(IMAGE_ASSET_MANIFEST_SCHEMA_VERSION);
    expect(decodeImageAssetManifest(encoded).data).toEqual(manifest);
    expect(() => decodeImageAssetManifest(legacyV5))
      .toThrow('Failed to decode image asset manifest (schemaVersion: 5)');
    expect(() => decodeImageAssetManifest({
      schemaVersion: 4,
      data: manifest,
    })).toThrow('Failed to decode image asset manifest (schemaVersion: 4)');
  });

  it('rejects pre-envelope and future manifests instead of starting empty', () => {
    expect(() => decodeImageAssetManifest({ schemaVersion: 3, entries: { legacy: {} } }))
      .toThrow('Failed to decode image asset manifest (schemaVersion: 3)');
    expect(() => decodeImageAssetManifest({
      schemaVersion: IMAGE_ASSET_MANIFEST_SCHEMA_VERSION + 1,
      data: {},
    })).toThrow(
      `Failed to decode image asset manifest (schemaVersion: ${
        IMAGE_ASSET_MANIFEST_SCHEMA_VERSION + 1
      })`,
    );
  });

  it('uses a fixed 10-character hash in the v1 namespace', () => {
    const outputHash = '0123456789abcdef'.repeat(4);
    expect(selectHashPrefix(outputHash)).toBe('0123456789');
    expect(buildImageAssetKey({
      name: '林若悠',
      variant: 'image',
      outputHash,
    })).toBe('characters/images/v1/林若悠.image.0123456789.webp');
  });

  it('rejects multiple OG variants for one main image under the current profile', () => {
    const first = manifestEntry('https://example.com/first.png');
    const second = manifestEntry(
      'https://example.com/second.png',
      sourceEntry({
        version: 'v49',
        sourceUrl: 'https://example.com/second.png',
      }),
    );
    second.variants.og = {
      ...second.variants.og,
      key: 'characters/images/v1/林若悠.og.cccccccccc.jpg',
      url: 'https://cdn.example/lin.og.cccccccccc.jpg',
      outputHash: 'c'.repeat(64),
    };
    const manifest: ImageAssetManifest = {
      generatedAt,
      profileFingerprint: createImageProfileFingerprint(),
      entries: {
        [first.sourceUrl]: first,
        [second.sourceUrl]: second,
      },
    };

    expect(() => encodeImageAssetManifest(manifest))
      .toThrow('one OG variant per main image URL');
  });
});

describe('source grouping', () => {
  it('keeps the zero-based entity image position in each usage', () => {
    const grouped = groupEntriesBySourceUrl([
      sourceEntry(),
      sourceEntry({ theme: 'special', index: 1 }),
    ]);

    expect(grouped).toEqual([{
      sourceUrl,
      representativeName: '林若悠',
      usages: [
        { version: 'v53', name: '林若悠', index: 0 },
        { version: 'v53', name: '林若悠', index: 1 },
      ],
    }]);
  });

  it('discovers legacy and v53 snapshot images through the same entry model', () => {
    const legacy = readSourceImageEntries(['v52']);
    const current = readSourceImageEntries(['v53']);

    expect(legacy.some((entry) => entry.theme === 'default')).toBe(true);
    expect(legacy.some((entry) => entry.theme === 'female')).toBe(true);
    expect(current.some((entry) => entry.theme === 'special')).toBe(true);
    expect(current.some((entry) => !['default', 'female', 'special'].includes(entry.theme)))
      .toBe(true);
    expect(current.some((entry) => entry.index > 0)).toBe(true);
    expect(current.every((entry) => /^https?:\/\//u.test(entry.sourceUrl))).toBe(true);
  });

  it('keeps the v6 usage wire shape independent of the discovery domain', () => {
    const encoded = encodeImageAssetManifest({
      generatedAt,
      profileFingerprint: createImageProfileFingerprint(),
      entries: {
        [sourceUrl]: manifestEntry(sourceUrl),
      },
    });

    expect(encoded.schemaVersion).toBe(6);
    expect(encoded.data.entries[sourceUrl]?.usages).toEqual([{
      version: 'v53',
      name: '林若悠',
      index: 0,
    }]);
  });
});

describe('image transformation', () => {
  it('creates one lossless WebP, one OG JPEG, and an inline WebP LQIP', async () => {
    const source = await sourceImage();
    const outputs = await runPromise(transformImageVariants(source));
    const imageMetadata = await sharp(outputs.image.bytes).metadata();
    const lqip = Buffer.from(outputs.image.blurDataURL.split(',')[1]!, 'base64');
    const [sourcePixels, imagePixels] = await Promise.all([
      sharp(source).ensureAlpha().raw().toBuffer(),
      sharp(outputs.image.bytes).ensureAlpha().raw().toBuffer(),
    ]);

    expect(imageMetadata).toMatchObject({ format: 'webp', width: 24, height: 36 });
    expect(imagePixels).toEqual(sourcePixels);
    expect(await sharp(lqip).metadata()).toMatchObject({ format: 'webp' });
    expect(outputs.image.blurDataURL.length).toBeLessThanOrEqual(2_048);
    expect(outputs.og.info.format).toBe('jpeg');
    expect(outputs).not.toHaveProperty('portrait');
    expect(outputs).not.toHaveProperty('thumb');
  });

  it('derives the same OG whenever normalization produces the same main image', async () => {
    const fromSource = await runPromise(transformImageVariants(await sourceImage()));
    const fromNormalizedMain = await runPromise(transformImageVariants(fromSource.image.bytes));

    expect(fromNormalizedMain.image.bytes).toEqual(fromSource.image.bytes);
    expect(fromNormalizedMain.og.bytes).toEqual(fromSource.og.bytes);
  });
});

describe('incremental sync', () => {
  it('uploads image and OG once, then skips a complete manifest match without fetching', async () => {
    const uploadObject = vi.fn(async (_upload: ImageAssetUpload) => undefined);
    const first = await sync({
      entries: [sourceEntry()],
      manifest: createImageAssetManifest(),
      now: () => new Date(generatedAt),
      fetchImage: async () => sourceImage(),
      fetchExistingObject: async () => undefined,
      uploadObject,
    });

    expect(uploadObject).toHaveBeenCalledTimes(2);
    expect(first.entries[sourceUrl]?.variants.image.blurDataURL)
      .toMatch(/^data:image\/webp;base64,/u);
    expect(first.entries[sourceUrl]?.variants.image.key)
      .toMatch(/^characters\/images\/v1\/林若悠\.image\.[a-f0-9]{10}\.webp$/u);

    const fetchImage = vi.fn(async () => {
      throw new Error('should not fetch');
    });
    const second = await sync({
      entries: [sourceEntry()],
      manifest: first,
      now: () => new Date(generatedAt),
      fetchImage,
      uploadObject,
    });
    expect(second).toEqual(first);
    expect(fetchImage).not.toHaveBeenCalled();
    expect(uploadObject).toHaveBeenCalledTimes(2);
  });

  it('verify-content downloads but does not transform or upload unchanged content', async () => {
    const bytes = await sourceImage();
    const uploadObject = vi.fn(async () => undefined);
    const manifest = await sync({
      entries: [sourceEntry()],
      manifest: createImageAssetManifest(),
      now: () => new Date(generatedAt),
      fetchImage: async () => bytes,
      fetchExistingObject: async () => undefined,
      uploadObject,
    });
    uploadObject.mockClear();
    const fetchImage = vi.fn(async () => bytes);

    await sync({
      entries: [sourceEntry()],
      manifest,
      now: () => new Date(generatedAt),
      verifyContent: true,
      fetchImage,
      uploadObject,
    });
    expect(fetchImage).toHaveBeenCalledOnce();
    expect(uploadObject).not.toHaveBeenCalled();
  });

  it('reuses matching immutable objects left by an interrupted batch', async () => {
    const bytes = await sourceImage();
    const outputs = await runPromise(transformImageVariants(bytes));
    const uploadObject = vi.fn(async () => undefined);
    const fetchExistingObject = vi.fn(async (url: string) => (
      url.endsWith('.webp') ? outputs.image.bytes : outputs.og.bytes
    ));

    const manifest = await sync({
      entries: [sourceEntry()],
      manifest: createImageAssetManifest(),
      now: () => new Date(generatedAt),
      fetchImage: async () => bytes,
      fetchExistingObject,
      uploadObject,
    });

    expect(fetchExistingObject).toHaveBeenCalledTimes(2);
    expect(uploadObject).not.toHaveBeenCalled();
    expect(manifest.entries[sourceUrl]).toBeDefined();
  });

  it('refuses to overwrite an immutable object with mismatched content', async () => {
    const bytes = await sourceImage();

    await expect(sync({
      entries: [sourceEntry()],
      manifest: createImageAssetManifest(),
      now: () => new Date(generatedAt),
      fetchImage: async () => bytes,
      fetchExistingObject: async () => Buffer.from('unexpected'),
      uploadObject: async () => undefined,
    })).rejects.toThrow('Existing immutable R2 object hash mismatch');
  });

  it('reuses a complete managed main image and its canonical OG after HEAD checks', async () => {
    const {
      manifest,
      upstreamAsset,
      managedUsage,
    } = await managedReuseFixture();
    const checkExistingObject = vi.fn(async () => true);
    const fetchImage = vi.fn(async () => {
      throw new Error('Managed asset reuse must not transform the source');
    });
    const uploadObject = vi.fn(async (_upload: ImageAssetUpload) => undefined);

    const next = await sync({
      entries: [managedUsage],
      manifest,
      now: () => new Date(generatedAt),
      checkExistingObject,
      fetchImage,
      fetchExistingObject: async () => {
        throw new Error('Default managed reuse must use HEAD only');
      },
      uploadObject,
    });

    const reused = next.entries[managedUsage.sourceUrl];
    expect(checkExistingObject).toHaveBeenCalledTimes(2);
    expect(fetchImage).not.toHaveBeenCalled();
    expect(uploadObject).not.toHaveBeenCalled();
    expect(reused?.sourceHash).toBe(upstreamAsset.variants.image.outputHash);
    expect(reused?.variants).toEqual(upstreamAsset.variants);
  });

  it('regenerates only a missing managed OG from the canonical main image', async () => {
    const {
      manifest,
      outputs,
      upstreamAsset,
      managedUsage,
    } = await managedReuseFixture();
    const uploadObject = vi.fn(async (_upload: ImageAssetUpload) => undefined);

    const next = await sync({
      entries: [managedUsage],
      manifest,
      now: () => new Date(generatedAt),
      checkExistingObject: async (url) => url !== upstreamAsset.variants.og.url,
      fetchImage: async () => outputs.image.bytes,
      fetchExistingObject: async () => undefined,
      uploadObject,
    });

    expect(uploadObject).toHaveBeenCalledOnce();
    expect(uploadObject.mock.calls[0]?.[0]).toMatchObject({
      key: upstreamAsset.variants.og.key,
      contentType: 'image/jpeg',
    });
    expect(next.entries[managedUsage.sourceUrl]?.variants)
      .toEqual(upstreamAsset.variants);
  });

  it('fails closed when a managed source or immutable variant has invalid content', async () => {
    const {
      manifest,
      outputs,
      upstreamAsset,
      managedUsage,
    } = await managedReuseFixture();

    await expect(sync({
      entries: [managedUsage],
      manifest,
      now: () => new Date(generatedAt),
      verifyContent: true,
      checkExistingObject: async () => {
        throw new Error('verify-content must not use HEAD-only checks');
      },
      fetchExistingObject: async (url) => (
        url === upstreamAsset.variants.image.url
          ? outputs.image.bytes
          : Buffer.from('corrupt OG')
      ),
      uploadObject: async () => undefined,
    })).rejects.toThrow('Managed immutable asset hash mismatch');
  });

  it('reports why a source failed, which fetch names only in its cause', async () => {
    const { summary } = await syncImageAssetsWithSummary({
      cdnBaseUrl: 'https://assets.daoyuan.invalid',
      log: () => undefined,
      entries: [sourceEntry()],
      manifest: createImageAssetManifest(),
      fetchImage: async () => { throw new TypeError('fetch failed', { cause: new Error('read ECONNRESET') }); },
      uploadObject: async () => undefined,
    });
    expect(summary.failures).toEqual([expect.stringContaining('fetch failed: read ECONNRESET')]);
  });

  it('fails the batch on a 10-character key collision', async () => {
    const bytes = await sourceImage();
    const outputs = await runPromise(transformImageVariants(bytes));
    const imageHash = createHash('sha256').update(outputs.image.bytes).digest('hex');
    const collidingKey = buildImageAssetKey({
      name: '林若悠',
      variant: 'image',
      outputHash: imageHash,
    });
    const existing = manifestEntry(
      'https://example.com/old.png',
      sourceEntry({ version: 'v49', sourceUrl: 'https://example.com/old.png' }),
    );
    existing.variants.image = {
      ...existing.variants.image,
      key: collidingKey,
      outputHash: 'f'.repeat(64),
    };
    const manifest: ImageAssetManifest = {
      generatedAt,
      profileFingerprint: createImageProfileFingerprint(),
      entries: { [existing.sourceUrl]: existing },
    };

    await expect(sync({
      entries: [sourceEntry()],
      manifest,
      now: () => new Date(generatedAt),
      fetchImage: async () => bytes,
      uploadObject: async () => undefined,
    })).rejects.toThrow('10-character image hash collision');
  });
});
