import path from 'node:path';
import { describe, expect, it } from '@jest/globals';
import { REGISTERED_VERSION_KEYS } from '@/modules/catalog/versioning';
import type { CharacterData } from '@/modules/catalog/character/domain';
import type { ImageAssetManifest } from '../images/sync-r2-images';
import {
  applyImageAssetManifest,
  buildApplauseFeaturedTopDatasetFingerprint,
  buildChangelog,
  getApplauseCharacterRegistryOutputPath,
  getDatasetCharacterOutputPathForVersion,
  getDatasetFortuneOutputPathForVersion,
  getDatasetIndexManifestOutputPath,
  getDatasetIndexOutputPathForVersion,
  getDatasetManifestOutputPath,
  getSourcePathForVersion,
  imageMapsForVersion,
  scopeOverlayImagesToVersion,
  selectLatestIsoTimestamp,
} from './build-data';

describe('selectLatestIsoTimestamp', () => {
  it('uses the newest provided timestamp', () => {
    const generatedAt = selectLatestIsoTimestamp([
      '2026-06-01T00:00:00.000Z',
      '2026-06-08T00:00:00.000Z',
      '2026-06-07T12:00:00.000Z',
    ]);

    expect(generatedAt.toISOString()).toBe('2026-06-08T00:00:00.000Z');
  });
});

describe('versioned build paths', () => {
  it('maps concrete versions to source json paths', () => {
    expect(REGISTERED_VERSION_KEYS.map(getSourcePathForVersion).map((item) => (
      path.relative(process.cwd(), item).replaceAll(path.sep, '/')
    ))).toEqual([
      'data/catalog/versions/v49/source.json',
      'data/catalog/versions/v50/source.json',
      'data/catalog/versions/v51/source.json',
      'data/catalog/versions/v52/source.json',
    ]);
  });

  it('maps dataset module paths for concrete versions', () => {
    expect(getApplauseCharacterRegistryOutputPath().replaceAll(path.sep, '/')).toMatch(
      /public\/applause-character-registry\.json$/,
    );
    expect(getDatasetManifestOutputPath().replaceAll(path.sep, '/')).toMatch(/src\/generated\/catalog\/manifest\.ts$/);
    expect(getDatasetIndexManifestOutputPath().replaceAll(path.sep, '/')).toMatch(
      /src\/generated\/catalog\/index-manifest\.ts$/,
    );
    expect(getDatasetIndexOutputPathForVersion('v51').replaceAll(path.sep, '/')).toMatch(
      /src\/generated\/catalog\/v51\/index\.json$/,
    );
    expect(getDatasetCharacterOutputPathForVersion('v51', 12).replaceAll(path.sep, '/')).toMatch(
      /src\/generated\/catalog\/v51\/characters\/12\.json$/,
    );
    expect(getDatasetFortuneOutputPathForVersion('v52').replaceAll(path.sep, '/')).toMatch(
      /src\/generated\/catalog\/v52\/fortunes\/index\.json$/,
    );
  });

  it('fingerprints only stable featured Top dataset fields independent of input order', () => {
    const base = {
      v49: {
        characters: [
          { id: 2, name: '乙', realmTier: '筑基期' },
          { id: 1, name: '甲', realmTier: '炼气期' },
        ],
      },
      v50: { characters: [{ id: 1, name: '甲', realmTier: '金丹期' }] },
      v51: { characters: [{ id: 1, name: '甲', realmTier: '元婴期' }] },
      v52: { characters: [{ id: 1, name: '甲', realmTier: '化神期' }] },
    } as const;
    const reordered = {
      ...base,
      v49: { characters: [...base.v49.characters].reverse() },
    };
    const renamed = {
      ...base,
      v52: { characters: [{ ...base.v52.characters[0], name: '甲二' }] },
    };
    const withStagedDataset = {
      ...base,
      staged: { characters: [{ id: 999, name: '未发布人物', realmTier: '未知' }] },
    };

    const fingerprint = buildApplauseFeaturedTopDatasetFingerprint(base);
    expect(fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(buildApplauseFeaturedTopDatasetFingerprint(reordered)).toBe(fingerprint);
    expect(buildApplauseFeaturedTopDatasetFingerprint(withStagedDataset)).toBe(fingerprint);
    expect(buildApplauseFeaturedTopDatasetFingerprint(renamed)).not.toBe(fingerprint);
  });

  it('selects only the requested version image map from source json', () => {
    const mvuImages = {
      v49: { 林若悠: 'json.png' },
      v50: { 林若悠: 'v50.png' },
      v51: { 林若悠: 'v51.png' },
      v52: { 林若悠: 'v52.png' },
    };

    expect(imageMapsForVersion('v49', mvuImages)).toEqual({
      v49: {
        林若悠: 'json.png',
      },
      v50: {},
      v51: {},
      v52: {},
    });
    expect(imageMapsForVersion('v50', mvuImages)).toEqual({
      v49: {},
      v50: {
        林若悠: 'v50.png',
      },
      v51: {},
      v52: {},
    });
    expect(imageMapsForVersion('v52', mvuImages)).toEqual({
      v49: {},
      v50: {},
      v51: {},
      v52: {
        林若悠: 'v52.png',
      },
    });
  });

  it('keeps empty-string image overrides for the selected version', () => {
    expect(
      scopeOverlayImagesToVersion(
        {
          林若悠: {
            images: {
              v49: 'old.png',
              v50: '',
              v52: 'newest.png',
            },
          },
        },
        'v50',
      ),
    ).toEqual({
      林若悠: {
        images: {
          v50: '',
        },
      },
    });
  });
});

describe('image asset manifest integration', () => {
  it('reuses source URL manifest assets so stale usage names do not create changelog image changes', () => {
    const sourceUrl = 'https://free-img.example/ligong-huahuo.png';
    const portraitUrl = 'https://cdn.daoyuan.mayuworld.com/characters/images/%E7%92%83%E5%AE%AB%E8%8A%B1%E7%81%AB.portrait.b73a0f.webp';
    const thumbUrl = 'https://cdn.daoyuan.mayuworld.com/characters/images/%E7%92%83%E5%AE%AB%E8%8A%B1%E7%81%AB.thumb.4b4cdd.webp';

    const makeData = (version: CharacterData['sourceVersion']): CharacterData => ({
      schemaVersion: 2,
      sourceVersion: version,
      generatedAt: '2026-06-15T00:00:00.000Z',
      stats: {
        sourceEntries: 1,
        characterCount: 1,
        imageCount: 1,
        excludedEntries: 0,
        namelessCount: 0,
        missingGenderCount: 0,
        missingRealmCount: 0,
        missingImageCount: 0,
      },
      characters: [{
        id: 271,
        name: '璃宫花火',
        aliases: [],
        enabled: true,
        sourceComment: '人物详情：璃宫花火',
        affiliation: '合欢宗',
        affiliations: ['合欢宗'],
        gender: '女',
        world: '玄天界',
        realm: '合体中期',
        realmTier: '合体期',
        rawText: '璃宫花火设定',
        image: sourceUrl,
      }],
    });

    const manifest: ImageAssetManifest = {
      schemaVersion: 3,
      generatedAt: '2026-06-15T00:00:00.000Z',
      variantConfigFingerprint: 'fingerprint',
      entries: {
        [sourceUrl]: {
          sourceUrl,
          sourceHash: 'sourcehash',
          variantConfigFingerprint: 'fingerprint',
          usages: [
            { version: 'v51', name: '璃宫花火', portraitVariant: 'male' },
            { version: 'v52', name: '璃宫火花', portraitVariant: 'male' },
          ],
          variants: {
            portrait: {
              key: 'characters/images/璃宫花火.portrait.b73a0f.webp',
              url: portraitUrl,
              hash: 'b73a0f',
              width: 1024,
              height: 1536,
              bytes: 1234,
            },
            thumb: {
              key: 'characters/images/璃宫花火.thumb.4b4cdd.webp',
              url: thumbUrl,
              hash: '4b4cdd',
              width: 512,
              height: 768,
              bytes: 567,
            },
          },
        },
      },
    };

    const datasets = {
      v49: applyImageAssetManifest(makeData('v49'), manifest),
      v50: applyImageAssetManifest(makeData('v50'), manifest),
      v51: applyImageAssetManifest(makeData('v51'), manifest),
      v52: applyImageAssetManifest(makeData('v52'), manifest),
    };
    const changelog = buildChangelog(datasets);

    expect(datasets.v52.characters[0]).toMatchObject({
      image: portraitUrl,
      imageThumb: thumbUrl,
    });
    expect(changelog.find((entry) => entry.version === 'v52')?.updated).toEqual([]);
  });

  it('applies R2 portrait, thumbnail, and OG assets without adding per-version image maps', () => {
    const data: CharacterData = {
      schemaVersion: 2,
      sourceVersion: 'v51',
      generatedAt: '2026-06-15T00:00:00.000Z',
      stats: {
        sourceEntries: 1,
        characterCount: 1,
        imageCount: 1,
        excludedEntries: 0,
        namelessCount: 0,
        missingGenderCount: 0,
        missingRealmCount: 0,
        missingImageCount: 0,
      },
      characters: [{
        id: 1,
        name: '林若悠',
        aliases: [],
        enabled: true,
        sourceComment: '林若悠',
        affiliation: '玉灵宫',
        affiliations: ['玉灵宫'],
        gender: '女',
        world: '玄天界',
        realm: '元婴期',
        realmTier: '元婴期',
        rawText: '林若悠',
        image: 'https://free-img.example/lin.png',
      }],
    };

    const next = applyImageAssetManifest(data, {
      schemaVersion: 3,
      generatedAt: '2026-06-15T00:00:00.000Z',
      variantConfigFingerprint: 'fingerprint',
      entries: {
        'https://free-img.example/lin.png': {
          sourceUrl: 'https://free-img.example/lin.png',
          sourceHash: 'sourcehash',
          variantConfigFingerprint: 'fingerprint',
          usages: [{ version: 'v51', name: '林若悠', portraitVariant: 'male' }],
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
            og: {
              key: 'characters/images/林若悠.og.789abc.jpg',
              url: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E6%9E%97%E8%8B%A5%E6%82%A0.og.789abc.jpg',
              hash: '789abc',
              width: 512,
              height: 768,
              bytes: 456,
            },
          },
        },
      },
    });

    expect(next.characters[0]).toMatchObject({
      image: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E6%9E%97%E8%8B%A5%E6%82%A0.portrait.abcdef.webp',
      imageThumb: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E6%9E%97%E8%8B%A5%E6%82%A0.thumb.123456.webp',
      imageOg: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E6%9E%97%E8%8B%A5%E6%82%A0.og.789abc.jpg',
      imageSize: { width: 1024, height: 1536 },
      imageThumbSize: { width: 512, height: 768 },
      imageOgSize: { width: 512, height: 768 },
    });
    expect(next.characters[0]).not.toHaveProperty('images');
  });

  it('applies R2 assets to female portrait variants by manifest usage', () => {
    const data: CharacterData = {
      schemaVersion: 2,
      sourceVersion: 'v52',
      generatedAt: '2026-06-15T00:00:00.000Z',
      stats: {
        sourceEntries: 1,
        characterCount: 1,
        imageCount: 1,
        femalePortraitVariantCount: 1,
        excludedEntries: 0,
        namelessCount: 0,
        missingGenderCount: 0,
        missingRealmCount: 0,
        missingImageCount: 0,
      },
      characters: [{
        id: 1,
        name: '韩立',
        aliases: [],
        enabled: true,
        sourceComment: '韩立',
        affiliation: '散修',
        affiliations: ['散修'],
        gender: '男',
        world: '玄天界',
        realm: '炼气期',
        realmTier: '炼气期',
        rawText: '韩立',
        image: 'https://free-img.example/han-male.png',
        portraitVariants: {
          female: {
            image: 'https://free-img.example/han-female.png',
          },
        },
      }],
    };

    const next = applyImageAssetManifest(data, {
      schemaVersion: 3,
      generatedAt: '2026-06-15T00:00:00.000Z',
      variantConfigFingerprint: 'fingerprint',
      entries: {
        'https://free-img.example/han-male.png': {
          sourceUrl: 'https://free-img.example/han-male.png',
          sourceHash: 'malehash',
          variantConfigFingerprint: 'fingerprint',
          usages: [{ version: 'v52', name: '韩立', portraitVariant: 'male' }],
          variants: {
            portrait: {
              key: 'characters/images/韩立.portrait.111111.webp',
              url: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E9%9F%A9%E7%AB%8B.portrait.111111.webp',
              hash: '111111',
              width: 1024,
              height: 1536,
              bytes: 1234,
            },
            thumb: {
              key: 'characters/images/韩立.thumb.222222.webp',
              url: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E9%9F%A9%E7%AB%8B.thumb.222222.webp',
              hash: '222222',
              width: 512,
              height: 768,
              bytes: 567,
            },
            og: {
              key: 'characters/images/韩立.og.333333.jpg',
              url: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E9%9F%A9%E7%AB%8B.og.333333.jpg',
              hash: '333333',
              width: 512,
              height: 768,
              bytes: 456,
            },
          },
        },
        'https://free-img.example/han-female.png': {
          sourceUrl: 'https://free-img.example/han-female.png',
          sourceHash: 'femalehash',
          variantConfigFingerprint: 'fingerprint',
          usages: [{ version: 'v52', name: '韩立', portraitVariant: 'female' }],
          variants: {
            portrait: {
              key: 'characters/images/韩立.portrait.aaaaaa.webp',
              url: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E9%9F%A9%E7%AB%8B.portrait.aaaaaa.webp',
              hash: 'aaaaaa',
              width: 900,
              height: 1350,
              bytes: 1234,
            },
            thumb: {
              key: 'characters/images/韩立.thumb.bbbbbb.webp',
              url: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E9%9F%A9%E7%AB%8B.thumb.bbbbbb.webp',
              hash: 'bbbbbb',
              width: 512,
              height: 768,
              bytes: 567,
            },
            og: {
              key: 'characters/images/韩立.og.cccccc.jpg',
              url: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E9%9F%A9%E7%AB%8B.og.cccccc.jpg',
              hash: 'cccccc',
              width: 512,
              height: 768,
              bytes: 456,
            },
          },
        },
      },
    });

    expect(next.stats.imageCount).toBe(1);
    expect(next.characters[0]).toMatchObject({
      image: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E9%9F%A9%E7%AB%8B.portrait.111111.webp',
      imageThumb: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E9%9F%A9%E7%AB%8B.thumb.222222.webp',
      imageOg: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E9%9F%A9%E7%AB%8B.og.333333.jpg',
      portraitVariants: {
        female: {
          image: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E9%9F%A9%E7%AB%8B.portrait.aaaaaa.webp',
          imageThumb: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E9%9F%A9%E7%AB%8B.thumb.bbbbbb.webp',
          imageOg: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E9%9F%A9%E7%AB%8B.og.cccccc.jpg',
          imageSize: { width: 900, height: 1350 },
          imageThumbSize: { width: 512, height: 768 },
          imageOgSize: { width: 512, height: 768 },
        },
      },
    });
  });

  it('ignores stale manifest entries when the current source image no longer matches', () => {
    const data: CharacterData = {
      schemaVersion: 2,
      sourceVersion: 'v51',
      generatedAt: '2026-06-15T00:00:00.000Z',
      stats: {
        sourceEntries: 1,
        characterCount: 1,
        imageCount: 1,
        excludedEntries: 0,
        namelessCount: 0,
        missingGenderCount: 0,
        missingRealmCount: 0,
        missingImageCount: 0,
      },
      characters: [{
        id: 1,
        name: '林若悠',
        aliases: [],
        enabled: true,
        sourceComment: '林若悠',
        affiliation: '玉灵宫',
        affiliations: ['玉灵宫'],
        gender: '女',
        world: '玄天界',
        realm: '元婴期',
        realmTier: '元婴期',
        rawText: '林若悠',
        image: 'https://free-img.example/lin-v2.png',
      }],
    };

    const next = applyImageAssetManifest(data, {
      schemaVersion: 3,
      generatedAt: '2026-06-15T00:00:00.000Z',
      variantConfigFingerprint: 'fingerprint',
      entries: {
        'https://free-img.example/lin-v1.png': {
          sourceUrl: 'https://free-img.example/lin-v1.png',
          sourceHash: 'sourcehash',
          variantConfigFingerprint: 'fingerprint',
          usages: [{ version: 'v51', name: '林若悠', portraitVariant: 'male' }],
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
            og: {
              key: 'characters/images/林若悠.og.789abc.jpg',
              url: 'https://cdn.daoyuan.mayuworld.com/characters/images/%E6%9E%97%E8%8B%A5%E6%82%A0.og.789abc.jpg',
              hash: '789abc',
              width: 512,
              height: 768,
              bytes: 456,
            },
          },
        },
      },
    });

    expect(next.characters[0]).toMatchObject({
      image: 'https://free-img.example/lin-v2.png',
    });
    expect(next.characters[0].imageSize).toBeUndefined();
    expect(next.characters[0]).not.toHaveProperty('imageThumb');
    expect(next.characters[0]).not.toHaveProperty('imageThumbSize');
  });
});

describe('changelog generation', () => {
  function character(
    id: number,
    image: string,
    imageThumb: string,
  ): CharacterData['characters'][number] {
    return {
      id,
      name: '林若悠',
      aliases: [],
      enabled: true,
      sourceComment: '林若悠',
      affiliation: '玉灵宫',
      affiliations: ['玉灵宫'],
      gender: '女',
      world: '玄天界',
      realm: '元婴期',
      realmTier: '元婴期',
      rawText: '林若悠',
      image,
      imageThumb,
    };
  }

  function dataset(version: CharacterData['sourceVersion'], characterImage: string, characterImageThumb: string): CharacterData {
    return {
      schemaVersion: 2,
      sourceVersion: version,
      generatedAt: '2026-06-15T00:00:00.000Z',
      stats: {
        sourceEntries: 1,
        characterCount: 1,
        imageCount: 1,
        excludedEntries: 0,
        namelessCount: 0,
        missingGenderCount: 0,
        missingRealmCount: 0,
        missingImageCount: 0,
      },
      characters: [character(1, characterImage, characterImageThumb)],
    };
  }

  function datasetWithThumbSize(
    version: CharacterData['sourceVersion'],
    characterImage: string,
    characterImageThumb: string,
    imageThumbSize: { width: number; height: number },
  ): CharacterData {
    const next = dataset(version, characterImage, characterImageThumb);
    next.characters[0].imageThumbSize = imageThumbSize;
    return next;
  }

  it('only includes thumbnail URLs for portrait change comparisons', () => {
    const changelog = buildChangelog({
      v49: dataset('v49', 'lin-v49.portrait.webp', 'lin-v49.thumb.webp'),
      v50: dataset('v50', 'lin-v50.portrait.webp', 'lin-v50.thumb.webp'),
      v51: dataset('v51', 'lin-v50.portrait.webp', 'lin-v50.thumb.webp'),
      v52: dataset('v52', 'lin-v50.portrait.webp', 'lin-v50.thumb.webp'),
    });

    const v50Entry = changelog.find((entry) => entry.version === 'v50');

    expect(v50Entry?.updated[0]?.image).toEqual({
      oldThumb: 'lin-v49.thumb.webp',
      newThumb: 'lin-v50.thumb.webp',
    });
  });

  it('includes thumbnail sizes for changelog optimistic modal shells', () => {
    const changelog = buildChangelog({
      v49: datasetWithThumbSize('v49', 'lin-v49.portrait.webp', 'lin-v49.thumb.webp', { width: 400, height: 600 }),
      v50: datasetWithThumbSize('v50', 'lin-v50.portrait.webp', 'lin-v50.thumb.webp', { width: 512, height: 768 }),
      v51: datasetWithThumbSize('v51', 'lin-v50.portrait.webp', 'lin-v50.thumb.webp', { width: 512, height: 768 }),
      v52: datasetWithThumbSize('v52', 'lin-v50.portrait.webp', 'lin-v50.thumb.webp', { width: 512, height: 768 }),
    });

    const v49Entry = changelog.find((entry) => entry.version === 'v49');
    const v50Entry = changelog.find((entry) => entry.version === 'v50');

    expect(v49Entry?.added[0]).toMatchObject({
      imageThumb: 'lin-v49.thumb.webp',
      imageThumbSize: { width: 400, height: 600 },
    });
    expect(v50Entry?.updated[0]).toMatchObject({
      imageThumb: 'lin-v50.thumb.webp',
      imageThumbSize: { width: 512, height: 768 },
      image: {
        oldThumb: 'lin-v49.thumb.webp',
        oldThumbSize: { width: 400, height: 600 },
        newThumb: 'lin-v50.thumb.webp',
        newThumbSize: { width: 512, height: 768 },
      },
    });
  });

  it('omits portrait URLs from added changelog entries', () => {
    const changelog = buildChangelog({
      v49: dataset('v49', 'lin-v49.portrait.webp', 'lin-v49.thumb.webp'),
      v50: dataset('v50', 'lin-v49.portrait.webp', 'lin-v49.thumb.webp'),
      v51: dataset('v51', 'lin-v49.portrait.webp', 'lin-v49.thumb.webp'),
      v52: dataset('v52', 'lin-v49.portrait.webp', 'lin-v49.thumb.webp'),
    });

    const v49Entry = changelog.find((entry) => entry.version === 'v49');

    expect(v49Entry?.added[0]).toEqual(expect.not.objectContaining({
      image: expect.stringContaining('portrait'),
    }));
    expect(v49Entry?.added[0]).toMatchObject({
      imageThumb: 'lin-v49.thumb.webp',
    });
  });
});
