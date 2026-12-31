import { describe, expect, it } from 'vitest';

import type { SchemaEnvelope } from '@daoyuan/schema/versioned-envelope';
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
  datasetGalleryCodec,
  datasetIndexCodec,
  datasetLoreFileCodec,
  datasetLoreIndexCodec,
  projectDatasetGalleryCharacter,
  type CatalogChangelogArtifactEntry,
  type DatasetCharacterFile,
  type DatasetFortuneIndex,
  type DatasetIndex,
  type DatasetLoreFile,
  type DatasetLoreIndex,
} from '@daoyuan/data/artifacts';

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

it('reads a published builtin gallery v1 with no optional portraits', () => {
  const frozen = '{"schemaVersion":1,"data":{"sourceVersion":"v52","characters":[{"id":2,"name":"林若悠","aliases":[],"affiliation":"玉灵宫","gender":"女","world":"仙界","realm":"玄仙初期","realmTier":"玄仙境","cardSummary":"玉灵宫圣女"}]}}';
  expect(datasetGalleryCodec.decodeJson(frozen).data.characters).toMatchObject([{ id: 2, cardSummary: '玉灵宫圣女' }]);
});

it('accepts only ordered gallery cards, dropping unknown fields, in the supported envelope', () => {
  const card = projectDatasetGalleryCharacter(character);
  const gallery = { sourceVersion: 'v52' as const, characters: [card] };
  const wire = datasetGalleryCodec.encode(gallery);
  expect(datasetGalleryCodec.decode(wire).data).toEqual(gallery);
  expect(datasetGalleryCodec.safeDecode({ ...wire, schemaVersion: 2 }).success).toBe(false);
  for (const invalid of [[card, card], [{ ...card, portrait: { url: 'bad' } }]]) {
    expect(datasetGalleryCodec.safeDecode({ ...wire, data: { ...gallery, characters: invalid } }).success).toBe(false);
  }
  const portrait = { url: 'https://images.example/2.webp', width: 1, height: 1, added: true };
  const later = [{ ...card, rawText: 'extra', femalePortrait: portrait }];
  const { added: _added, ...known } = portrait;
  expect(datasetGalleryCodec.decode({ ...wire, data: { ...gallery, characters: later } }).data.characters)
    .toEqual([{ ...card, femalePortrait: known }]);
});

describe('Dataset index ordering and realm validation', () => {
  const twoCharacters: DatasetIndex = {
    ...datasetIndexData,
    stats: { ...datasetIndexData.stats, sourceEntries: 2, characterCount: 2 },
    characters: [datasetIndexData.characters[0]!, {
      ...datasetIndexData.characters[0]!, id: 3, name: '韩立',
    }],
  };

  it('rejects unordered identities and invalid realm tiers independently', () => {
    const current = datasetIndexCodec.encode(twoCharacters);
    for (const characters of [
      [...twoCharacters.characters].reverse(),
      [{ ...twoCharacters.characters[0]!, realmTier: 'invalid' }, twoCharacters.characters[1]!],
    ]) {
      expect(datasetIndexCodec.safeDecode({
        ...current, data: { ...twoCharacters, characters },
      }).success).toBe(false);
    }
  });
});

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
    images: [],
  },
};

describe('Lore managed image artifact contract', () => {
  it('reads retained v2 indexes and discards their redundant search text', () => {
    const v2 = {
      schemaVersion: 2,
      data: {
        ...datasetLoreIndexData,
        entries: [{ id: 0, category: '境界体系', title: '境界', keys: [], searchText: '境界资料' }],
      },
    };
    expect(datasetLoreIndexCodec.decode(v2)).toEqual({ schemaVersion: 3, data: datasetLoreIndexData });
    expect(datasetLoreIndexCodec.safeDecode({ schemaVersion: 2, data: datasetLoreIndexData }).success).toBe(false);
  });

  it('round-trips complete managed image metadata in Lore detail only', () => {
    const loreWithManagedImage = {
      ...datasetLoreFileData,
      entry: {
        ...datasetLoreFileData.entry,
        images: [managedImage('https://example.com/realm-map.webp', 'map')],
      },
    };

    const encoded = datasetLoreFileCodec.encode(loreWithManagedImage);
    expect(encoded.schemaVersion).toBe(3);
    expect(encoded.data.entry.images).toEqual(loreWithManagedImage.entry.images);
    expect(datasetLoreIndexCodec.encode(datasetLoreIndexData).data.entries[0])
      .not.toHaveProperty('images');
  });
});

const fortuneByCategory: DatasetFortuneIndex['stats']['byCategory'] = {
  true: 1,
  restricted: 0,
  female: 0,
  neutral: 0,
  male: 0,
  'heavy-female': 0,
  tiandao: 0,
  jiuqi: 0,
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
const legacyChangelogEntry = {
  ...changelogEntry,
  added: [{
    name: '林若悠',
    gender: '女',
    realm: '玄仙初期',
    realmTier: '玄仙境',
    affiliation: '玉灵宫',
    imageThumb: 'https://example.com/lin.thumb.webp',
    imageThumbSize: { width: 240, height: 360 },
  }],
};

type ArtifactCase = Readonly<{
  name: string;
  currentVersion: number;
  encode: () => SchemaEnvelope<number, unknown>;
  decode: (value: unknown) => SchemaEnvelope<number, unknown>;
  safeDecode: (value: unknown) => { success: boolean };
  legacy: readonly unknown[];
  malformedData: unknown;
}>;

const artifactCases: readonly ArtifactCase[] = [
  {
    name: 'dataset index',
    currentVersion: DATASET_INDEX_SCHEMA_VERSION,
    encode: () => datasetIndexCodec.encode(datasetIndexData),
    decode: (value) => datasetIndexCodec.decode(value),
    safeDecode: (value) => datasetIndexCodec.safeDecode(value),
    legacy: [{ schemaVersion: 2, ...datasetIndexData }],
    malformedData: {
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
    legacy: [{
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
    }],
    malformedData: {
      ...datasetCharacterData,
      character: { ...character, realmTier: '未来境界' },
    },
  },
  {
    name: 'lore index',
    currentVersion: DATASET_LORE_INDEX_SCHEMA_VERSION,
    encode: () => datasetLoreIndexCodec.encode(datasetLoreIndexData),
    decode: (value) => datasetLoreIndexCodec.decode(value),
    safeDecode: (value) => datasetLoreIndexCodec.safeDecode(value),
    legacy: [{ schemaVersion: 1, ...datasetLoreIndexData }],
    malformedData: {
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
    legacy: [{ schemaVersion: 1, ...datasetLoreFileData }],
    malformedData: {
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
    legacy: [{ schemaVersion: 1, ...datasetFortuneIndexData }, { schemaVersion: 2, data: datasetFortuneIndexData }],
    malformedData: {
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
    legacy: [
      [legacyChangelogEntry],
      { schemaVersion: 2, data: { entries: [legacyChangelogEntry] } },
    ],
    malformedData: { entries: [{ ...changelogEntry, version: 'v999' }] },
  },
];

describe.each(artifactCases)('$name artifact codec', (artifact) => {
  it('round-trips the current Envelope', () => {
    const current = artifact.encode();
    expect(current.schemaVersion).toBe(artifact.currentVersion);
    expect(artifact.decode(current)).toEqual(current);
  });

  it('rejects its historical representation', () => {
    for (const legacy of artifact.legacy) {
      expect(artifact.safeDecode(legacy).success).toBe(false);
    }
  });

  it('strips additive fields while preserving known data', () => {
    const current = artifact.encode();
    const additive = {
      ...current,
      additiveEnvelopeField: true,
      data: { ...(current.data as object), additiveDataField: true },
    };
    expect(artifact.decode(additive)).toEqual(current);
  });

  it('rejects future versions and malformed data', () => {
    const current = artifact.encode();
    expect(artifact.safeDecode({
      ...current,
      schemaVersion: artifact.currentVersion + 1,
    }).success).toBe(false);
    expect(artifact.safeDecode({ ...current, data: artifact.malformedData }).success).toBe(false);
  });
});
