import path from 'node:path';

import type { CharacterData } from '@daoyuan/catalog/character/domain';
import { REGISTERED_VERSION_KEYS, type ConcreteVersionKey } from '@daoyuan/catalog/versioning';
import { describe, expect, it } from 'vitest';

import {
  createImageProfileFingerprint,
  type ImageAssetManifest,
  type ImageAssetManifestEntry,
} from '../images/sync-r2-images';
import type { SourcePortraits } from '../images/portrait-sources';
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
  getPortraitsPathForVersion,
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

function portrait(url: string) {
  return {
    url,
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
  const primaryPortrait = portrait('https://cdn.example/default.webp');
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
    image: primaryPortrait.url,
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
      imageCount: 1,
      femalePortraitVariantCount: 0,
      excludedEntries: 0,
      namelessCount: 0,
      missingGenderCount: 0,
      missingRealmCount: 0,
      missingImageCount: 0,
    },
    characters: [record],
  };
}

function canonicalData(
  version: ConcreteVersionKey,
  primaryPortrait: ReturnType<typeof portrait>,
): CharacterData {
  return {
    ...data(version),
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
      portraits: {
        default: [primaryPortrait],
        female: [],
        special: [],
      },
    }],
  };
}

function manifestEntry(
  sourceUrl: string,
  version: ConcreteVersionKey,
  portraitType: 'default' | 'female' | 'special',
  index: number,
  suffix: string,
): ImageAssetManifestEntry {
  return {
    sourceUrl,
    sourceHash: hash,
    profileFingerprint,
    usages: [{ version, name: '林若悠', portraitType, index }],
    variants: {
      image: {
        key: `characters/images/v1/林若悠.image.${suffix}.webp`,
        url: `https://cdn.example/林若悠.image.${suffix}.webp`,
        outputHash: hash,
        width: 1024,
        height: 1536,
        bytes: 100,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
      og: {
        key: `characters/images/v1/林若悠.og.${suffix}.jpg`,
        url: `https://cdn.example/林若悠.og.${suffix}.jpg`,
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

  it('derives source, portraits, and output paths for v53', () => {
    expect(path.relative(process.cwd(), getSourcePathForVersion('v53')).replaceAll(path.sep, '/'))
      .toBe('data/catalog/versions/v53/source.json');
    expect(path.relative(process.cwd(), getPortraitsPathForVersion('v53')).replaceAll(path.sep, '/'))
      .toBe('data/catalog/versions/v53/portraits.json');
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
  const portraits: SourcePortraits = {
    default: {
      林若悠: [
        'https://source.example/default-1.png',
        'https://source.example/default-2.png',
      ],
    },
    female: { 林若悠: ['https://source.example/female.png'] },
    special: { 林若悠: ['https://source.example/special.png'] },
  };
  const entries = Object.fromEntries([
    ['https://source.example/default-1.png', manifestEntry(
      'https://source.example/default-1.png', 'v53', 'default', 0, 'aaaaaaaaaa',
    )],
    ['https://source.example/default-2.png', manifestEntry(
      'https://source.example/default-2.png', 'v53', 'default', 1, 'bbbbbbbbbb',
    )],
    ['https://source.example/female.png', manifestEntry(
      'https://source.example/female.png', 'v53', 'female', 0, 'cccccccccc',
    )],
    ['https://source.example/special.png', manifestEntry(
      'https://source.example/special.png', 'v53', 'special', 0, 'dddddddddd',
    )],
  ]);

  it('projects ordered canonical portrait arrays without compatibility fields', () => {
    const result = applyImageAssetManifest(data('v53'), portraits, imageManifest(entries));
    const projected = result.characters[0]!;

    expect(projected.portraits.default).toHaveLength(2);
    expect(projected.portraits.female).toHaveLength(1);
    expect(projected.portraits.special).toHaveLength(1);
    expect(projected.portraits.default[0]?.blurDataURL)
      .toBe('data:image/webp;base64,UklGRg==');
    expect(projected).not.toHaveProperty('image');
    expect(projected).not.toHaveProperty('imageSize');
    expect(projected).not.toHaveProperty('imageOg');
    expect(projected).not.toHaveProperty('imageOgSize');
    expect(projected).not.toHaveProperty('imageThumb');
    expect(projected).not.toHaveProperty('portraitVariants');
  });

  it('fails closed when an exact usage is absent', () => {
    const incomplete = { ...entries };
    delete incomplete['https://source.example/default-2.png'];
    expect(() => applyImageAssetManifest(
      data('v53'),
      portraits,
      imageManifest(incomplete),
    )).toThrow('Image Manifest is missing usage');
  });

  it('fails closed when the manifest profile is stale', () => {
    expect(() => applyImageAssetManifest(data('v53'), portraits, {
      ...imageManifest(entries),
      profileFingerprint: 'f'.repeat(64),
    })).toThrow('Image Manifest profile is stale');
  });
});

describe('changelog generation', () => {
  it('writes complete canonical portraits for current and changed images', () => {
    const datasets = Object.fromEntries(REGISTERED_VERSION_KEYS.map((version) => [
      version,
      (() => {
        const primaryPortrait = portrait(`https://cdn.example/${version}.webp`);
        return canonicalData(version, primaryPortrait);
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
