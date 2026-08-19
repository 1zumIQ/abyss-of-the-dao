import { describe, expect, it } from 'vitest';

import type { SchemaEnvelope } from '@daoyuan/schema/versioned-envelope';
import type { ConcreteVersionKey } from '@daoyuan/catalog/versioning';
import {
  CATALOG_CHANGELOG_SCHEMA_VERSION,
  DATASET_CHARACTER_SCHEMA_VERSION,
  DATASET_FORTUNE_INDEX_SCHEMA_VERSION,
  DATASET_INDEX_SCHEMA_VERSION,
  DATASET_LORE_FILE_SCHEMA_VERSION,
  DATASET_LORE_INDEX_SCHEMA_VERSION,
  catalogChangelogCodec,
  datasetCharacterCodec,
  datasetFortuneIndexCodec,
  datasetIndexCodec,
  datasetLoreFileCodec,
  datasetLoreIndexCodec,
  type CatalogChangelogArtifactEntry,
  type DatasetCharacterFile,
  type DatasetFortuneIndex,
  type DatasetIndex,
  type DatasetLoreFile,
  type DatasetLoreIndex,
} from '@daoyuan/catalog-data/artifacts';

const GENERATED_AT = '2026-07-16T00:00:00.000Z';

function managedImage(url: string, theme: string) {
  return {
    url,
    theme,
    tags: [],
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

const character: DatasetCharacterFile['character'] = {
  id: 2,
  name: '林若悠',
  aliases: ['玉灵宫圣女'],
  enabled: true,
  sourceComment: '详细人物:林若悠',
  affiliation: '玉灵宫',
  gender: '女',
  world: '仙界',
  realm: '玄仙初期',
  realmTier: '玄仙境',
  rawText: '人物资料',
  images: [
    managedImage('https://example.com/lin.webp', 'default'),
    managedImage('https://example.com/lin-female.webp', 'female'),
    managedImage('https://example.com/lin-special.webp', 'special'),
  ],
};
const { images: characterImages, ...legacyCharacterBase } = character;
const legacyPortrait = ({ theme: _theme, tags: _tags, comment: _comment, ...image }: typeof characterImages[number]) => image;

const datasetIndexData: DatasetIndex = {
  sourceVersion: 'v52',
  generatedAt: GENERATED_AT,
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
    id: character.id,
    name: character.name,
    aliases: character.aliases,
    realmTier: character.realmTier,
  }],
};

const datasetCharacterData: DatasetCharacterFile = {
  sourceVersion: 'v52',
  character,
};

const loreByCategory: DatasetLoreIndex['stats']['byCategory'] = {
  境界体系: 1,
  宗门体系: 0,
  经济体系: 0,
  数值体系: 0,
  炼丹炼器: 0,
  种族: 0,
  势力: 0,
  妖族势力: 0,
  地点: 0,
  秘境: 0,
  物品: 0,
  灵宠: 0,
  功法神通: 0,
  世界规则: 0,
  叙事机制: 0,
  其它底层机制: 0,
};
const datasetLoreIndexData: DatasetLoreIndex = {
  sourceVersion: 'v52',
  generatedAt: GENERATED_AT,
  stats: { sourceEntries: 1, loreCount: 1, byCategory: loreByCategory },
  entries: [{
    id: 0,
    category: '境界体系',
    title: '境界',
    keys: [],
    searchText: '境界',
  }],
};
const datasetLoreFileData: DatasetLoreFile = {
  sourceVersion: 'v52',
  entry: {
    id: 0,
    category: '境界体系',
    title: '境界',
    keys: [],
    enabled: true,
    sourceComment: '世界书:境界',
    rawText: '境界资料',
  },
};

const fortuneByCategory: DatasetFortuneIndex['stats']['byCategory'] = {
  true: 1,
  restricted: 0,
  female: 0,
  neutral: 0,
  male: 0,
  'heavy-female': 0,
  heavy: 0,
};
const datasetFortuneIndexData: DatasetFortuneIndex = {
  sourceVersion: 'v52',
  generatedAt: GENERATED_AT,
  stats: { fortuneCount: 1, byCategory: fortuneByCategory },
  categories: [{ id: 'true', label: '真气运', count: 1 }],
  fortunes: [{
    id: 0,
    category: 'true',
    categoryLabel: '真气运',
    sourcePool: 'trueFortunePresets',
    name: '天命',
    description: '测试气运',
  }],
};

const changelogEntry: CatalogChangelogArtifactEntry = {
  version: 'v52',
  label: 'v52',
  added: [],
  removed: [],
  updated: [],
};
const catalogChangelogData = { entries: [changelogEntry] };

type ArtifactCase = Readonly<{
  name: string;
  currentVersion: number;
  encode: () => SchemaEnvelope<number, unknown>;
  decode: (value: unknown) => SchemaEnvelope<number, unknown>;
  safeDecode: (value: unknown) => { success: boolean };
  legacy: unknown;
  malformed: unknown;
  acceptsLegacy?: boolean;
  acceptsAdditiveFields?: boolean;
  addUnknownFields?: (current: SchemaEnvelope<number, unknown>) => unknown;
}>;

const artifactCases: readonly ArtifactCase[] = [
  {
    name: 'dataset index',
    currentVersion: DATASET_INDEX_SCHEMA_VERSION,
    encode: () => datasetIndexCodec.encode(datasetIndexData),
    decode: (value) => datasetIndexCodec.decode(value),
    safeDecode: (value) => datasetIndexCodec.safeDecode(value),
    legacy: { schemaVersion: 2, ...datasetIndexData },
    malformed: {
      schemaVersion: 2,
      ...datasetIndexData,
      stats: { ...datasetIndexData.stats, characterCount: 2 },
    },
  },
  {
    name: 'dataset character file',
    currentVersion: DATASET_CHARACTER_SCHEMA_VERSION,
    encode: () => datasetCharacterCodec.encode(datasetCharacterData),
    decode: (value) => datasetCharacterCodec.decode(value),
    safeDecode: (value) => datasetCharacterCodec.safeDecode(value),
    legacy: {
      schemaVersion: 4,
      data: {
        ...datasetCharacterData,
        character: {
          ...legacyCharacterBase,
          portraits: {
            default: [legacyPortrait(characterImages[0]!)],
            female: [legacyPortrait(characterImages[1]!)],
            special: [legacyPortrait(characterImages[2]!)],
          },
        },
      },
    },
    acceptsAdditiveFields: false,
    malformed: {
      schemaVersion: DATASET_CHARACTER_SCHEMA_VERSION,
      data: {
        ...datasetCharacterData,
        character: { ...character, realmTier: '未来境界' },
      },
    },
    addUnknownFields: (current) => ({
      ...current,
      additiveEnvelopeField: true,
      data: {
        ...(current.data as DatasetCharacterFile),
        additiveDataField: true,
        character: {
          ...(current.data as DatasetCharacterFile).character,
          additiveCharacterField: true,
        },
      },
    }),
  },
  {
    name: 'lore index',
    currentVersion: DATASET_LORE_INDEX_SCHEMA_VERSION,
    encode: () => datasetLoreIndexCodec.encode(datasetLoreIndexData),
    decode: (value) => datasetLoreIndexCodec.decode(value),
    safeDecode: (value) => datasetLoreIndexCodec.safeDecode(value),
    legacy: { schemaVersion: 1, ...datasetLoreIndexData },
    malformed: {
      schemaVersion: 1,
      ...datasetLoreIndexData,
      stats: { ...datasetLoreIndexData.stats, loreCount: 2 },
    },
  },
  {
    name: 'lore file',
    currentVersion: DATASET_LORE_FILE_SCHEMA_VERSION,
    encode: () => datasetLoreFileCodec.encode(datasetLoreFileData),
    decode: (value) => datasetLoreFileCodec.decode(value),
    safeDecode: (value) => datasetLoreFileCodec.safeDecode(value),
    legacy: { schemaVersion: 1, ...datasetLoreFileData },
    malformed: {
      schemaVersion: 1,
      ...datasetLoreFileData,
      entry: { ...datasetLoreFileData.entry, id: -1 },
    },
  },
  {
    name: 'fortune index',
    currentVersion: DATASET_FORTUNE_INDEX_SCHEMA_VERSION,
    encode: () => datasetFortuneIndexCodec.encode(datasetFortuneIndexData),
    decode: (value) => datasetFortuneIndexCodec.decode(value),
    safeDecode: (value) => datasetFortuneIndexCodec.safeDecode(value),
    legacy: { schemaVersion: 1, ...datasetFortuneIndexData },
    malformed: {
      schemaVersion: 1,
      ...datasetFortuneIndexData,
      stats: { ...datasetFortuneIndexData.stats, fortuneCount: 2 },
    },
  },
  {
    name: 'catalog changelog',
    currentVersion: CATALOG_CHANGELOG_SCHEMA_VERSION,
    encode: () => catalogChangelogCodec.encode(catalogChangelogData),
    decode: (value) => catalogChangelogCodec.decode(value),
    safeDecode: (value) => catalogChangelogCodec.safeDecode(value),
    legacy: [changelogEntry],
    malformed: [{ ...changelogEntry, version: 'v999' as ConcreteVersionKey }],
  },
];

describe.each(artifactCases)('$name artifact codec', (artifact) => {
  it('round-trips the current Envelope', () => {
    const current = artifact.encode();
    expect(current.schemaVersion).toBe(artifact.currentVersion);
    expect(artifact.decode(current)).toEqual(current);
  });

  it('migrates its legacy representation to the current Envelope', () => {
    if (artifact.acceptsLegacy === false) {
      expect(artifact.safeDecode(artifact.legacy).success).toBe(false);
    } else {
      expect(artifact.decode(artifact.legacy)).toEqual(artifact.encode());
    }
  });

  it('strips additive fields while preserving known data', () => {
    const current = artifact.encode();
    const additive = artifact.addUnknownFields?.(current) ?? {
      ...current,
      additiveEnvelopeField: true,
      data: { ...(current.data as object), additiveDataField: true },
    };
    if (artifact.acceptsAdditiveFields === false) {
      expect(artifact.safeDecode(additive).success).toBe(false);
    } else {
      expect(artifact.decode(additive)).toEqual(current);
    }
  });

  it('rejects future versions and malformed data', () => {
    const current = artifact.encode();
    expect(artifact.safeDecode({
      ...current,
      schemaVersion: artifact.currentVersion + 1,
    }).success).toBe(false);
    expect(artifact.safeDecode(artifact.malformed).success).toBe(false);
  });
});

describe('catalog changelog migrations', () => {
  const legacyEntry = {
    version: 'v52' as const,
    label: 'v52',
    added: [{
      name: '林若悠',
      gender: '女',
      realm: '玄仙初期',
      realmTier: '玄仙境',
      affiliation: '玉灵宫',
      imageThumb: 'https://example.com/lin.thumb.webp',
      imageThumbSize: { width: 240, height: 360 },
    }],
    removed: [{ name: '旧人物' }],
    updated: [{
      name: '韩立',
      image: {
        oldThumb: 'https://example.com/han.old.thumb.webp',
        newThumb: 'https://example.com/han.new.thumb.webp',
        newThumbSize: { width: 320, height: 480 },
      },
      settings: [],
      textUpdatedFields: ['description'],
      gender: '男',
      realm: '化神初期',
      realmTier: '化神期',
      affiliation: '青元宫',
      imageThumb: 'https://example.com/han.new.thumb.webp',
      imageThumbSize: { width: 320, height: 480 },
    }],
  };
  const migratedEntry = {
    version: 'v52',
    label: 'v52',
    added: [{
      name: '林若悠',
      gender: '女',
      realm: '玄仙初期',
      realmTier: '玄仙境',
      affiliation: '玉灵宫',
      portrait: {
        url: 'https://example.com/lin.thumb.webp',
        width: 240,
        height: 360,
      },
    }],
    removed: [{ name: '旧人物' }],
    updated: [{
      name: '韩立',
      image: {
        oldPortrait: {
          url: 'https://example.com/han.old.thumb.webp',
        },
        newPortrait: {
          url: 'https://example.com/han.new.thumb.webp',
          width: 320,
          height: 480,
        },
      },
      settings: [],
      textUpdatedFields: ['description'],
      gender: '男',
      realm: '化神初期',
      realmTier: '化神期',
      affiliation: '青元宫',
      portrait: {
        url: 'https://example.com/han.new.thumb.webp',
        width: 320,
        height: 480,
      },
    }],
  };

  it('migrates v1 arrays while preserving URLs and known dimensions', () => {
    expect(catalogChangelogCodec.decode([legacyEntry])).toEqual({
      schemaVersion: 3,
      data: { entries: [migratedEntry] },
    });
  });

  it('keeps accepting additive fields inside historical image sizes', () => {
    const additiveLegacyEntry = {
      ...legacyEntry,
      added: [{
        ...legacyEntry.added[0],
        imageThumbSize: {
          ...legacyEntry.added[0]?.imageThumbSize,
          additive: true,
        },
      }],
    };

    expect(catalogChangelogCodec.decode([additiveLegacyEntry])).toEqual({
      schemaVersion: 3,
      data: { entries: [migratedEntry] },
    });
  });

  it('migrates v2 Envelopes without inventing blur placeholders', () => {
    expect(catalogChangelogCodec.decode({
      schemaVersion: 2,
      data: { entries: [legacyEntry] },
    })).toEqual({
      schemaVersion: 3,
      data: { entries: [migratedEntry] },
    });
  });

  it('fails closed for unknown future versions', () => {
    expect(catalogChangelogCodec.safeDecode({
      schemaVersion: 4,
      data: { entries: [] },
    }).success).toBe(false);
  });
});
