import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it, jest } from '@jest/globals';
import {
  IMAGE_ASSET_MANIFEST_SCHEMA_VERSION,
  buildImageAssetKey,
  buildImageAssetUrl,
  createImageAssetManifest,
  createVariantConfigFingerprint,
  decodeImageAssetManifest,
  decodeImageAssetManifestJson,
  encodeImageAssetManifest,
  readImageAssetManifest,
  readSourceImageEntries,
  selectHashPrefix,
  selectImageRepresentativeName,
  syncImageAssets,
  transformImageVariants,
  parseArgs,
  writeImageAssetManifest,
  type SourceImageEntry,
} from './sync-r2-images';
import type { ConcreteVersionKey } from '@daoyuan/catalog/versioning';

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

function manifestVariantRecord(
  name: string,
  variant: 'portrait' | 'thumb' | 'og',
  hash: string,
) {
  const extension = variant === 'og' ? 'jpg' : 'webp';
  const key = `characters/images/${name}.${variant}.${hash}.${extension}`;
  return {
    key,
    url: `https://cdn.daoyuan.mayuworld.com/${encodeURIComponent(key)}`,
    hash,
    width: 512,
    height: 768,
    bytes: 1234,
  };
}

function legacyManifestVariants(name: string) {
  return {
    portrait: manifestVariantRecord(name, 'portrait', 'abcdef'),
    thumb: manifestVariantRecord(name, 'thumb', '123456'),
  };
}

describe('image asset manifest codec', () => {
  it('migrates v1 entries into source-based v4 data and strips unknown fields', () => {
    const decoded = decodeImageAssetManifest({
      schemaVersion: 1,
      generatedAt: '2026-07-16T08:00:00+08:00',
      variantConfigFingerprint: 'legacy-fingerprint',
      futureManifestField: true,
      entries: {
        'v51:林若悠': {
          version: 'v51',
          name: ' 林若悠 ',
          sourceUrl: ' https://example.test/lin.png ',
          sourceHash: 'source-hash',
          variantConfigFingerprint: 'legacy-fingerprint',
          variants: legacyManifestVariants('林若悠'),
          futureEntryField: true,
        },
      },
    });

    expect(decoded).toEqual({
      schemaVersion: IMAGE_ASSET_MANIFEST_SCHEMA_VERSION,
      data: {
        generatedAt: '2026-07-16T00:00:00.000Z',
        variantConfigFingerprint: 'legacy-fingerprint',
        entries: {
          'https://example.test/lin.png': {
            sourceUrl: 'https://example.test/lin.png',
            sourceHash: 'source-hash',
            variantConfigFingerprint: 'legacy-fingerprint',
            usages: [{ version: 'v51', name: '林若悠', portraitVariant: 'male' }],
            variants: legacyManifestVariants('林若悠'),
          },
        },
      },
    });
  });

  it('normalizes flat v3 and current v4 while stripping additive fields', () => {
    const current = createImageAssetManifest(new Date('2026-07-16T00:00:00.000Z'));
    const encoded = encodeImageAssetManifest(current);

    expect(decodeImageAssetManifest({
      schemaVersion: 3,
      ...current,
      futureV3Field: true,
    })).toEqual(encoded);
    expect(decodeImageAssetManifest({
      ...encoded,
      futureEnvelopeField: true,
      data: { ...encoded.data, futureDataField: true },
    })).toEqual(encoded);
  });

  it('writes only v4 Envelope and reads it back through the decoder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'daoyuan-r2-manifest-v4-'));
    const manifestPath = join(dir, 'image-assets.json');
    const current = createImageAssetManifest(new Date('2026-07-16T00:00:00.000Z'));

    try {
      writeImageAssetManifest(current, manifestPath);
      const source = readFileSync(manifestPath, 'utf8');

      expect(JSON.parse(source)).toEqual({
        schemaVersion: IMAGE_ASSET_MANIFEST_SCHEMA_VERSION,
        data: current,
      });
      expect(decodeImageAssetManifestJson(source).data).toEqual(current);
      expect(readImageAssetManifest(manifestPath)).toEqual(current);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects future versions and damaged JSON', () => {
    expect(() => decodeImageAssetManifest({
      schemaVersion: 5,
      data: createImageAssetManifest(),
    })).toThrow('Failed to decode image asset manifest (schemaVersion: 5).');
    expect(() => decodeImageAssetManifestJson('{')).toThrow(
      'Failed to decode image asset manifest (schemaVersion: unreadable).',
    );
  });
});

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
  it('creates lossless full portraits, thumbnails, and OG JPEG portraits', async () => {
    const source = await makePng(120, 120);
    const variants = await transformImageVariants(source, {
      thumb: { width: 40, height: 60 },
      og: { width: 40 },
    });

    expect(variants.portrait.info).toMatchObject({
      format: 'webp',
      width: 120,
      height: 120,
    });
    expect(variants.thumb.info).toMatchObject({
      format: 'webp',
      width: 60,
      height: 60,
    });
    expect(variants.og.info).toMatchObject({
      format: 'jpeg',
      width: 40,
      height: 40,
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
      portraitVariant: 'male',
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

    expect(encodeImageAssetManifest(manifest).schemaVersion).toBe(IMAGE_ASSET_MANIFEST_SCHEMA_VERSION);
    const record = manifest.entries['https://example.test/lin.png'];
    expect(record.sourceUrl).toBe('https://example.test/lin.png');
    expect(record.sourceHash).toBe(sourceHash);
    expect(record.usages).toEqual([{ version: 'v51', name: '林若悠', portraitVariant: 'male' }]);
    expect(record.variants.portrait.key).toMatch(/^characters\/images\/林若悠\.portrait\.[a-f0-9]{6}\.webp$/);
    expect(record.variants.thumb.key).toMatch(/^characters\/images\/林若悠\.thumb\.[a-f0-9]{6}\.webp$/);
    const ogVariant = record.variants.og;
    expect(ogVariant).toBeDefined();
    if (!ogVariant) throw new Error('Expected OG variant to be present');
    expect(ogVariant.key).toMatch(/^characters\/images\/林若悠\.og\.[a-f0-9]{6}\.jpg$/);
    expect(record.variants.thumb.width / record.variants.thumb.height).toBeCloseTo(2 / 3, 5);
    expect(ogVariant.width).toBe(512);
    expect(ogVariant.url).toMatch(/\.og\.[a-f0-9]{6}\.jpg$/);
    expect(uploads).toHaveLength(3);
    expect(uploads.map((upload) => upload.contentType).sort()).toEqual(['image/jpeg', 'image/webp', 'image/webp']);
    expect(uploads.every((upload) => upload.cacheControl === 'public, max-age=31536000, immutable')).toBe(true);
  });

  it('uploads only a missing OG variant for older WebP-only manifest entries', async () => {
    const source = await makePng(16, 24);
    const initial = await syncImageAssets({
      entries: [{ version: 'v51', name: '林若悠', portraitVariant: 'male', sourceUrl: 'https://example.test/lin.png' }],
      manifest: createImageAssetManifest(),
      fetchImage: async () => source,
      uploadObject: async () => undefined,
    });
    const existing = initial.entries['https://example.test/lin.png'];
    const webpOnlyVariants = {
      portrait: existing.variants.portrait,
      thumb: existing.variants.thumb,
    };
    const uploads: Array<{ key: string; bytes: Buffer; contentType: string; cacheControl: string }> = [];

    const next = await syncImageAssets({
      entries: [{ version: 'v51', name: '林若悠', portraitVariant: 'male', sourceUrl: 'https://example.test/lin.png' }],
      manifest: {
        ...initial,
        entries: {
          'https://example.test/lin.png': {
            ...existing,
            variants: webpOnlyVariants,
          },
        },
      },
      fetchImage: async () => source,
      uploadObject: async (upload) => {
        uploads.push(upload);
      },
    });

    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatchObject({
      contentType: 'image/jpeg',
      key: expect.stringMatching(/^characters\/images\/林若悠\.og\.[a-f0-9]{6}\.jpg$/),
    });
    expect(next.entries['https://example.test/lin.png'].variants.portrait).toEqual(existing.variants.portrait);
    expect(next.entries['https://example.test/lin.png'].variants.thumb).toEqual(existing.variants.thumb);
    const nextOgVariant = next.entries['https://example.test/lin.png'].variants.og;
    expect(nextOgVariant).toBeDefined();
    if (!nextOgVariant) throw new Error('Expected OG variant to be backfilled');
    expect(nextOgVariant.key).toMatch(
      /^characters\/images\/林若悠\.og\.[a-f0-9]{6}\.jpg$/,
    );
  });

  it('skips unchanged entries unless forced', async () => {
    const source = await makePng(16, 24);
    const initial = await syncImageAssets({
      entries: [{ version: 'v51', name: '林若悠', portraitVariant: 'male', sourceUrl: 'https://example.test/lin.png' }],
      manifest: createImageAssetManifest(),
      fetchImage: async () => source,
      uploadObject: async () => undefined,
    });
    const uploadObject = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);

    const next = await syncImageAssets({
      entries: [{ version: 'v51', name: '林若悠', portraitVariant: 'male', sourceUrl: 'https://example.test/lin.png' }],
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
      entries: [{ version: 'v51', name: '林若悠', portraitVariant: 'male', sourceUrl: 'https://example.test/lin.png' }],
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
      entries: [{ version: 'v51', name: '林若悠', portraitVariant: 'male', sourceUrl: 'https://example.test/lin.png' }],
      manifest,
      force: true,
      fetchImage: async () => source,
      uploadObject: async () => undefined,
    });

    expect(next.entries['https://example.test/lin.png'].variants.portrait.hash).toHaveLength(10);
    expect(next.entries['https://example.test/lin.png'].variants.thumb.hash).toHaveLength(6);
  });

  it('records male and female usages for the same source URL while uploading once', async () => {
    const source = await makePng(16, 24);
    const uploads: Array<{ key: string; bytes: Buffer; contentType: string; cacheControl: string }> = [];

    const manifest = await syncImageAssets({
      entries: [
        { version: 'v52', name: '韩立', portraitVariant: 'male', sourceUrl: 'https://example.test/shared.png' },
        { version: 'v52', name: '韩立', portraitVariant: 'female', sourceUrl: 'https://example.test/shared.png' },
      ],
      manifest: createImageAssetManifest(),
      fetchImage: async () => source,
      uploadObject: async (upload) => {
        uploads.push(upload);
      },
    });

    const record = manifest.entries['https://example.test/shared.png'];
    expect(uploads).toHaveLength(3);
    expect(record.usages).toEqual(expect.arrayContaining([
      { version: 'v52', name: '韩立', portraitVariant: 'male' },
      { version: 'v52', name: '韩立', portraitVariant: 'female' },
    ]));
    expect(record.variants.portrait.key).toMatch(/^characters\/images\/韩立\.portrait\.[a-f0-9]{6}\.webp$/);
    expect(record.variants.portrait.key).not.toContain('.female.');
  });

  it('prunes stale usages while published usages keep shared asset keys stable', async () => {
    const sourceA = await makePng(16, 24);
    const sourceB = await makePng(18, 24);
    const initial = await syncImageAssets({
      entries: [
        { version: 'v51', name: '广慧', portraitVariant: 'female', sourceUrl: 'https://example.test/a.png' },
        { version: 'v52', name: '广慧', portraitVariant: 'female', sourceUrl: 'https://example.test/a.png' },
        { version: 'v52', name: '慧空', portraitVariant: 'female', sourceUrl: 'https://example.test/b.png' },
      ],
      manifest: createImageAssetManifest(),
      fetchImage: async (sourceUrl) => (sourceUrl.endsWith('/a.png') ? sourceA : sourceB),
      uploadObject: async () => undefined,
    });
    const uploads: Array<{ key: string }> = [];

    const next = await syncImageAssets({
      entries: [
        { version: 'v52', name: '广慧', portraitVariant: 'female', sourceUrl: 'https://example.test/b.png' },
        { version: 'v52', name: '慧空', portraitVariant: 'female', sourceUrl: 'https://example.test/a.png' },
      ],
      manifest: initial,
      fetchImage: async (sourceUrl) => (sourceUrl.endsWith('/a.png') ? sourceA : sourceB),
      uploadObject: async (upload) => {
        uploads.push({ key: upload.key });
      },
    });

    expect(next.entries['https://example.test/a.png'].usages).toEqual([
      { version: 'v51', name: '广慧', portraitVariant: 'female' },
      { version: 'v52', name: '慧空', portraitVariant: 'female' },
    ]);
    expect(next.entries['https://example.test/b.png'].usages).toEqual([
      { version: 'v52', name: '广慧', portraitVariant: 'female' },
    ]);
    expect(next.entries['https://example.test/a.png'].variants).toEqual(
      initial.entries['https://example.test/a.png'].variants,
    );
    expect(next.entries['https://example.test/b.png'].variants.portrait.key).toMatch(/^characters\/images\/广慧\.portrait\.[a-f0-9]{6}\.webp$/);
    expect(uploads.map((upload) => upload.key)).toEqual([
      next.entries['https://example.test/b.png'].variants.portrait.key,
      next.entries['https://example.test/b.png'].variants.thumb.key,
      next.entries['https://example.test/b.png'].variants.og!.key,
    ]);
  });

  it('does not let a staged shared-image usage rename published asset variants', async () => {
    const source = await makePng(16, 24);
    const sourceUrl = 'https://example.test/shared-staged.png';
    const initial = await syncImageAssets({
      entries: [{ version: 'v51', name: 'B', portraitVariant: 'male', sourceUrl }],
      manifest: createImageAssetManifest(),
      fetchImage: async () => source,
      uploadObject: async () => undefined,
    });
    const existing = initial.entries[sourceUrl];
    const manifest = {
      ...initial,
      entries: {
        ...initial.entries,
        [sourceUrl]: {
          ...existing,
          usages: [
            ...existing.usages,
            { version: 'v52' as const, name: 'A', portraitVariant: 'male' as const },
          ],
        },
      },
    };
    const stagedVersion = 'v999' as ConcreteVersionKey;
    const fetchImage = jest.fn<() => Promise<Buffer>>().mockResolvedValue(source);
    const uploadObject = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);

    const next = await syncImageAssets({
      entries: [{ version: stagedVersion, name: 'C', portraitVariant: 'male', sourceUrl }],
      manifest,
      force: true,
      fetchImage,
      uploadObject,
    });

    expect(next.entries[sourceUrl].variants).toEqual(existing.variants);
    expect(next.entries[sourceUrl].usages).toEqual([
      { version: 'v51', name: 'B', portraitVariant: 'male' },
      { version: 'v52', name: 'A', portraitVariant: 'male' },
      { version: stagedVersion, name: 'C', portraitVariant: 'male' },
    ]);
    expect(fetchImage).not.toHaveBeenCalled();
    expect(uploadObject).not.toHaveBeenCalled();
    expect(selectImageRepresentativeName(next.entries[sourceUrl].usages, [
      'v51',
      'v52',
      stagedVersion,
    ])).toBe('A');
  });

  it('normalizes v2 manifest usages to explicit male usages when reading from disk', () => {
    const dir = mkdtempSync(join(tmpdir(), 'daoyuan-r2-manifest-'));
    const manifestPath = join(dir, 'image-assets.json');

    try {
      writeFileSync(
        manifestPath,
        JSON.stringify({
          schemaVersion: 2,
          generatedAt: '2026-06-15T00:00:00.000Z',
          variantConfigFingerprint: 'fingerprint',
          entries: {
            'https://example.test/lin.png': {
              sourceUrl: 'https://example.test/lin.png',
              sourceHash: 'sourcehash',
              variantConfigFingerprint: 'fingerprint',
              usages: [{ version: 'v51', name: '林若悠' }],
              variants: {
                portrait: {
                  key: 'characters/images/林若悠.portrait.abcdef.webp',
                  url: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E6%9E%97%E8%8B%A5%E6%82%A0.portrait.abcdef.webp',
                  hash: 'abcdef',
                  width: 1024,
                  height: 1536,
                  bytes: 1234,
                },
                thumb: {
                  key: 'characters/images/林若悠.thumb.123456.webp',
                  url: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E6%9E%97%E8%8B%A5%E6%82%A0.thumb.123456.webp',
                  hash: '123456',
                  width: 512,
                  height: 768,
                  bytes: 567,
                },
              },
            },
          },
        }),
      );

      const manifest = readImageAssetManifest(manifestPath);

      expect(encodeImageAssetManifest(manifest).schemaVersion).toBe(IMAGE_ASSET_MANIFEST_SCHEMA_VERSION);
      expect(manifest.entries['https://example.test/lin.png'].usages).toEqual([
        { version: 'v51', name: '林若悠', portraitVariant: 'male' },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('extracts v52 female portrait entries without carrying them into earlier versions', () => {
    const entries = readSourceImageEntries(['v51', 'v52']);

    expect(entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ version: 'v52', name: '韩立', portraitVariant: 'female' }),
    ]));
    expect(entries.some((entry) => entry.version === 'v51' && entry.portraitVariant === 'female')).toBe(false);
  });

  it('includes version-scoped manual image override usages', () => {
    const entries = readSourceImageEntries(['v52']);

    expect(entries).toEqual(expect.arrayContaining([
      expect.objectContaining({
        version: 'v52',
        name: '璃宫花火',
        portraitVariant: 'male',
        sourceUrl: 'https://free-img.400040.xyz/4/2026/05/25/6a1457853b3c2.png',
      }),
    ]));
    expect(entries).not.toEqual(expect.arrayContaining([
      expect.objectContaining({
        version: 'v52',
        name: '璃宫火花',
        portraitVariant: 'male',
        sourceUrl: 'https://free-img.400040.xyz/4/2026/05/25/6a1457853b3c2.png',
      }),
    ]));
  });

  it('lets source image overrides replace raw source usages', () => {
    const entries = readSourceImageEntries(['v52']);
    const femaleEntries = entries.filter((entry) => (
      entry.version === 'v52'
      && entry.portraitVariant === 'female'
      && (entry.name === '广慧' || entry.name === '慧空')
    ));

    expect(femaleEntries).toEqual([
      {
        version: 'v52',
        name: '广慧',
        portraitVariant: 'female',
        sourceUrl: 'https://i.postimg.cc/BQyq2kTg/1e139b23-3e03-422f-9d92-522c73b0031a.png',
      },
      {
        version: 'v52',
        name: '慧空',
        portraitVariant: 'female',
        sourceUrl: 'https://i.postimg.cc/V6nJr1rZ/96dc295b-fc7e-4209-a0e0-8535d26d008e.png',
      },
    ]);
  });
});

describe('argument parsing in sync script', () => {
  it('correctly parses --all', () => {
    const result = parseArgs(['--all']);
    expect(result.all).toBe(true);
    expect(result.versions).toEqual(['v49', 'v50', 'v51', 'v52']);
    expect(result.help).toBe(false);
  });

  it('correctly parses --version and --versions', () => {
    expect(parseArgs(['--version', 'v51']).versions).toEqual(['v51']);
    expect(parseArgs(['--versions', 'v51,v52']).versions).toEqual(['v51', 'v52']);
    expect(parseArgs(['--version=v49']).versions).toEqual(['v49']);
    expect(parseArgs(['--versions=v49,v50']).versions).toEqual(['v49', 'v50']);
    expect(parseArgs(['--version=v52']).versions).toEqual(['v52']);
  });

  it('correctly parses help flags', () => {
    expect(parseArgs(['--help']).help).toBe(true);
    expect(parseArgs(['-h']).help).toBe(true);
  });

  it('correctly parses optional flags like --force, --dry-run, and --verify-content', () => {
    const result = parseArgs(['--all', '--force', '--dry-run', '--verify-content']);
    expect(result.force).toBe(true);
    expect(result.dryRun).toBe(true);
    expect(result.verifyContent).toBe(true);
  });

  it('throws when no arguments are provided', () => {
    expect(() => parseArgs([])).toThrow(
      'You must specify either --all or --version/--versions to sync image assets.'
    );
  });

  it('throws on unknown arguments', () => {
    expect(() => parseArgs(['--invalid-flag'])).toThrow('Unknown argument: --invalid-flag');
  });

  it('throws on missing version values', () => {
    expect(() => parseArgs(['--version'])).toThrow('Missing value for --version');
    expect(() => parseArgs(['--versions'])).toThrow('Missing value for --versions');
  });

  it('throws when both --all and version specs are provided', () => {
    expect(() => parseArgs(['--all', '--version', 'v51'])).toThrow(
      'Cannot specify both --all and --version/--versions'
    );
    expect(() => parseArgs(['--version', 'v51', '--all'])).toThrow(
      'Cannot specify both --all and --version/--versions'
    );
  });

  it('throws on invalid versions', () => {
    expect(() => parseArgs(['--version', 'v99'])).toThrow('Invalid version: v99');
  });

  it('throws on empty versions specifier', () => {
    expect(() => parseArgs(['--version', ''])).toThrow('No versions specified');
  });
});
