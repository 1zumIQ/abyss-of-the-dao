import path from 'node:path';

import type { CharacterData } from '@daoyuan/catalog/character/domain';
import { LORE_CATEGORIES, type LoreData, type LoreRecord } from '@daoyuan/catalog/lore/domain';
import { REGISTERED_VERSION_KEYS, type ConcreteVersionKey } from '@daoyuan/catalog/versioning';
import { describe, expect, it } from 'vitest';

import {
  createImageProfileFingerprint,
  type ImageAssetManifest,
  type ImageAssetManifestEntry,
} from '../images/sync-r2-images';
import type { SourceImageDomains, SourceImageMap } from '../images/portrait-sources';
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
  getImagesPathForVersion,
  getSourcePathForVersion,
  getTermSummaryOutputPathForVersion,
  selectLatestIsoTimestamp,
} from './build-data';
import type {
  ExtractedCharacterData,
  ExtractedCharacterRecord,
} from './data-cleaner';

const generatedAt = '2026-07-28T00:00:00.000Z';
const profileFingerprint = createImageProfileFingerprint();
const hash = 'a'.repeat(64);

function image(url: string, theme = 'default', tags: string[] = [], comment?: string) {
  return {
    url,
    theme,
    tags,
    ...(comment === undefined ? {} : { comment }),
    width: 1024,
    height: 1536,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
    og: {
      url: `${url}.jpg`,
      width: 512,
      height: 768,
    },
  };
}

function character(name = '林若悠'): ExtractedCharacterRecord {
  return {
    id: 2,
    name,
    aliases: [],
    enabled: true,
    sourceComment: `详细人物:${name}`,
    affiliation: '玉灵宫',
    affiliations: ['玉灵宫'],
    gender: '女',
    world: '仙界',
    realm: '玄仙初期',
    realmTier: '玄仙境',
    rawText: `姓名：${name}`,
  };
}

function data(
  version: ConcreteVersionKey,
  record = character(),
): ExtractedCharacterData {
  return {
    schemaVersion: 4,
    sourceVersion: version,
    generatedAt,
    stats: {
      sourceEntries: 1,
      characterCount: 1,
      excludedEntries: 0,
      namelessCount: 0,
      missingGenderCount: 0,
      missingRealmCount: 0,
    },
    characters: [record],
  };
}

function loreData(entries: LoreRecord[] = []): LoreData {
  return {
    schemaVersion: 2,
    sourceVersion: 'v53',
    generatedAt,
    stats: {
      sourceEntries: entries.length,
      loreCount: entries.length,
      byCategory: Object.fromEntries(
        LORE_CATEGORIES.map((category) => [
          category,
          entries.filter((entry) => entry.category === category).length,
        ]),
      ) as LoreData['stats']['byCategory'],
    },
    entries,
  };
}

function imageDomains(character: SourceImageMap, sect: SourceImageMap = {}): SourceImageDomains {
  return { character, sect };
}

function canonicalData(
  version: ConcreteVersionKey,
  primaryImage: ReturnType<typeof image>,
): CharacterData {
  const extracted = data(version);
  return {
    ...extracted,
    stats: {
      ...extracted.stats,
      imageCount: 1,
      femalePortraitVariantCount: 0,
      missingImageCount: 0,
    },
    characters: [{
      id: 2,
      name: '林若悠',
      aliases: [],
      enabled: true,
      sourceComment: '详细人物:林若悠',
      affiliation: '玉灵宫',
      affiliations: ['玉灵宫'],
      gender: '女',
      world: '仙界',
      realm: '玄仙初期',
      realmTier: '玄仙境',
      rawText: '姓名：林若悠',
      images: [primaryImage],
    }],
  };
}

function manifestEntry(
  sourceUrl: string,
  version: ConcreteVersionKey,
  index: number,
  suffix: string,
  name = '林若悠',
): ImageAssetManifestEntry {
  return {
    sourceUrl,
    sourceHash: hash,
    profileFingerprint,
    usages: [{ version, name, index }],
    variants: {
      image: {
        key: `characters/images/v1/${name}.image.${suffix}.webp`,
        url: `https://cdn.example/${name}.image.${suffix}.webp`,
        outputHash: hash,
        width: 1024,
        height: 1536,
        bytes: 100,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
      og: {
        key: `characters/images/v1/${name}.og.${suffix}.jpg`,
        url: `https://cdn.example/${name}.og.${suffix}.jpg`,
        outputHash: hash,
        width: 512,
        height: 768,
        bytes: 50,
      },
    },
  };
}

function imageManifest(entries: ImageAssetManifest['entries']): ImageAssetManifest {
  return {
    generatedAt,
    profileFingerprint,
    entries,
  };
}

describe('deterministic build helpers', () => {
  it('uses the newest source timestamp', () => {
    expect(selectLatestIsoTimestamp([
      '2026-06-01T00:00:00.000Z',
      '2026-06-08T00:00:00.000Z',
      '2026-06-07T12:00:00.000Z',
    ]).toISOString()).toBe('2026-06-08T00:00:00.000Z');
  });

  it('derives source, images, and output paths for v53', () => {
    expect(path.relative(process.cwd(), getSourcePathForVersion('v53')).replaceAll(path.sep, '/'))
      .toBe('data/cards/5.3.0/source.json');
    expect(path.relative(process.cwd(), getSourcePathForVersion('v54')).replaceAll(path.sep, '/'))
      .toBe('data/cards/5.4.2/source.json');
    expect(path.relative(process.cwd(), getImagesPathForVersion('v53')).replaceAll(path.sep, '/'))
      .toBe('data/catalog/versions/v53/images.json');
    expect(getApplauseCharacterRegistryOutputPath()).toMatch(/applause-character-registry\.json$/u);
    expect(getDatasetManifestOutputPath()).toMatch(/generated\/catalog\/manifest\.ts$/u);
    expect(getDatasetIndexManifestOutputPath()).toMatch(/generated\/catalog\/index-manifest\.ts$/u);
    expect(getDatasetIndexOutputPathForVersion('v53')).toMatch(/v53\/index\.json$/u);
    expect(getDatasetCharacterOutputPathForVersion('v53', 12)).toMatch(/v53\/characters\/12\.json$/u);
    expect(getDatasetFortuneOutputPathForVersion('v53')).toMatch(/v53\/fortunes\/index\.json$/u);
    expect(getTermSummaryOutputPathForVersion('v53')).toMatch(/v53\/term-summaries\.json$/u);
  });

  it('fingerprints only configured published versions', () => {
    const datasets = Object.fromEntries(REGISTERED_VERSION_KEYS.map((version, index) => [
      version,
      { characters: [{ id: 1, name: `角色${index}`, realmTier: '炼气期' as const }] },
    ])) as Record<ConcreteVersionKey, { characters: Array<{
      id: number;
      name: string;
      realmTier: '炼气期';
    }> }>;
    const withUnpublishedDataset = {
      ...datasets,
      unpublished: {
        characters: [{ id: 999, name: '未发布人物', realmTier: '炼气期' as const }],
      },
    };

    expect(buildApplauseFeaturedTopDatasetFingerprint(withUnpublishedDataset))
      .toBe(buildApplauseFeaturedTopDatasetFingerprint(datasets));
  });
});

describe('image manifest projection', () => {
  const sourceImages: SourceImageMap = {
    林若悠: [
      { url: 'https://source.example/default-1.png', theme: 'default', tags: ['portrait'] },
      {
        url: 'https://source.example/default-2.png',
        theme: 'moonlit',
        tags: ['portrait', 'night'],
        comment: '月下立绘',
      },
      { url: 'https://source.example/female.png', theme: 'female', tags: [] },
      { url: 'https://source.example/special.png', theme: 'special', tags: ['event'] },
    ],
  };
  const entries = Object.fromEntries([
    ['https://source.example/default-1.png', manifestEntry(
      'https://source.example/default-1.png', 'v53', 0, 'aaaaaaaaaa',
    )],
    ['https://source.example/default-2.png', manifestEntry(
      'https://source.example/default-2.png', 'v53', 1, 'bbbbbbbbbb',
    )],
    ['https://source.example/female.png', manifestEntry(
      'https://source.example/female.png', 'v53', 2, 'cccccccccc',
    )],
    ['https://source.example/special.png', manifestEntry(
      'https://source.example/special.png', 'v53', 3, 'dddddddddd',
    )],
  ]);

  it('projects ordered canonical images and preserves open theme metadata', () => {
    const result = applyImageAssetManifest(
      data('v53'),
      loreData(),
      imageDomains(sourceImages),
      imageManifest(entries),
    );
    const projected = result.characters.characters[0]!;

    expect(projected.images).toHaveLength(4);
    expect(projected.images[0]?.blurDataURL)
      .toBe('data:image/webp;base64,UklGRg==');
    expect(projected.images[1]).toMatchObject({
      theme: 'moonlit',
      tags: ['portrait', 'night'],
      comment: '月下立绘',
    });
    expect(result.characters.stats.imageCount).toBe(4);
    expect(result.characters.stats.femalePortraitVariantCount).toBe(1);
    expect(result.characters.stats.missingImageCount).toBe(0);
    expect(projected).not.toHaveProperty('image');
    expect(projected).not.toHaveProperty('imageSize');
    expect(projected).not.toHaveProperty('imageOg');
    expect(projected).not.toHaveProperty('imageOgSize');
    expect(projected).not.toHaveProperty('imageThumb');
    expect(projected).not.toHaveProperty('portraitVariants');
  });

  it('projects no images for special own-property names with no source image', () => {
    for (const name of ['__proto__', 'constructor', 'toString']) {
      const result = applyImageAssetManifest(
        data('v53', character(name)),
        loreData(),
        imageDomains({}),
        imageManifest({}),
      );

      expect(result.characters.characters[0]?.name).toBe(name);
      expect(result.characters.characters[0]?.images).toEqual([]);
      expect(result.characters.stats.imageCount).toBe(0);
      expect(result.characters.stats.femalePortraitVariantCount).toBe(0);
      expect(result.characters.stats.missingImageCount).toBe(1);
    }
  });

  it('projects complete managed images to an exact Lore title through the same manifest', () => {
    const sectSourceUrl = 'https://source.example/yuling-map.png';
    const sectManifestEntry = manifestEntry(
      sectSourceUrl,
      'v53',
      0,
      'eeeeeeeeee',
      '玉灵宫',
    );
    const lore = loreData([{
      id: 1,
      category: '宗门体系',
      title: '玉灵宫',
      keys: [],
      enabled: true,
      sourceComment: '世界书:玉灵宫',
      rawText: '宗门资料',
      images: [],
    }]);
    const domains = imageDomains({}, {
      玉灵宫: [{ url: sectSourceUrl, theme: 'map', tags: ['WIKI-2026-W35'] }],
    });
    const manifest = imageManifest({ [sectSourceUrl]: sectManifestEntry });

    const result = applyImageAssetManifest(data('v53'), lore, domains, manifest);

    expect(result.lore.entries[0]?.images).toEqual([{
      url: 'https://cdn.example/玉灵宫.image.eeeeeeeeee.webp',
      width: 1024,
      height: 1536,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
      og: {
        url: 'https://cdn.example/玉灵宫.og.eeeeeeeeee.jpg',
        width: 512,
        height: 768,
      },
      theme: 'map',
      tags: ['WIKI-2026-W35'],
    }]);
    expect(() => applyImageAssetManifest(
      data('v53'),
      lore,
      domains,
      imageManifest({}),
    )).toThrow('Image Manifest is missing usage for sect');
  });

  it('fails closed when an exact usage is absent', () => {
    const incomplete = { ...entries };
    delete incomplete['https://source.example/default-2.png'];
    expect(() => applyImageAssetManifest(
      data('v53'),
      loreData(),
      imageDomains(sourceImages),
      imageManifest(incomplete),
    )).toThrow('Image Manifest is missing usage');
  });

  it('fails closed when the manifest profile is stale', () => {
    expect(() => applyImageAssetManifest(data('v53'), loreData(), imageDomains(sourceImages), {
      ...imageManifest(entries),
      profileFingerprint: 'f'.repeat(64),
    })).toThrow('Image Manifest profile is stale');
  });
});

describe('changelog generation', () => {
  it('detects worldbook-only changes without including their contents', () => {
    const datasets = Object.fromEntries(REGISTERED_VERSION_KEYS.map((version) => [
      version,
      canonicalData(version, image('https://cdn.example/portrait.webp')),
    ])) as Record<ConcreteVersionKey, CharacterData>;
    datasets.v53.characters[0].rawText += '\n关系：新增的世界书设定';

    const entries = buildChangelog(datasets);
    expect(entries.find((entry) => entry.version === 'v52')?.updated).toEqual([]);
    const updated = entries.find((entry) => entry.version === 'v53')?.updated;
    expect(updated).toHaveLength(1);
    expect(updated?.[0]).toMatchObject({ textUpdatedFields: ['rawText'], settings: [] });
    expect(JSON.stringify(updated)).not.toContain('新增的世界书设定');
  });

  it('writes complete canonical portraits for current and changed images', () => {
    const datasets = Object.fromEntries(REGISTERED_VERSION_KEYS.map((version) => [
      version,
      (() => {
        const primaryImage = image(`https://cdn.example/${version}.webp`);
        return canonicalData(version, primaryImage);
      })(),
    ])) as Record<ConcreteVersionKey, CharacterData>;

    const entries = buildChangelog(datasets);
    const v53 = entries.find((entry) => entry.version === 'v53');
    expect(v53?.updated[0]?.portrait).toEqual({
      url: 'https://cdn.example/v53.webp',
      width: 1024,
      height: 1536,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
    });
    expect(v53?.updated[0]?.image).toEqual({
      oldPortrait: {
        url: 'https://cdn.example/v52.webp',
        width: 1024,
        height: 1536,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
      newPortrait: {
        url: 'https://cdn.example/v53.webp',
        width: 1024,
        height: 1536,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
    });
  });
});
