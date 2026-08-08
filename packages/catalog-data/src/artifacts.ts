import {
  createEnvelopeSchema,
  createUnversionedLegacySchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import {
  GENDERS,
  REALM_TIERS,
  WORLDS,
} from '@daoyuan/catalog/character/domain';
import { LORE_CATEGORIES } from '@daoyuan/catalog/lore/domain';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import { z } from 'zod';

export const DATASET_INDEX_SCHEMA_VERSION = 3 as const;
export const DATASET_CHARACTER_SCHEMA_VERSION = 4 as const;
export const DATASET_LORE_INDEX_SCHEMA_VERSION = 2 as const;
export const DATASET_LORE_FILE_SCHEMA_VERSION = 2 as const;
export const DATASET_FORTUNE_INDEX_SCHEMA_VERSION = 2 as const;
export const CATALOG_CHANGELOG_SCHEMA_VERSION = 3 as const;

const positiveSafeIntegerSchema = z.number().int().safe().positive();
const nonNegativeSafeIntegerSchema = z.number().int().safe().nonnegative();
const concreteVersionSchema = z.enum(REGISTERED_VERSION_KEYS);
const canonicalIsoTimestampSchema = z.string().refine((value) => {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}, { message: 'Expected a canonical ISO timestamp' });

const characterImageSizeSchema = z.object({
  width: positiveSafeIntegerSchema,
  height: positiveSafeIntegerSchema,
});

const portraitAssetSchema = z.strictObject({
  url: z.string().url(),
  width: positiveSafeIntegerSchema,
  height: positiveSafeIntegerSchema,
  blurDataURL: z.string().regex(/^data:image\/webp;base64,/u),
  og: z.strictObject({
    url: z.string().url(),
    width: positiveSafeIntegerSchema,
    height: positiveSafeIntegerSchema,
  }),
});

const characterRecordBaseSchema = z.strictObject({
  id: positiveSafeIntegerSchema,
  name: z.string().min(1),
  aliases: z.array(z.string()),
  enabled: z.boolean(),
  sourceComment: z.string(),
  description: z.string().optional(),
  identity: z.string().optional(),
  position: z.string().optional(),
  appearance: z.string().optional(),
  personality: z.string().optional(),
  ability: z.string().optional(),
  deeds: z.string().optional(),
  affiliation: z.string(),
  affiliations: z.array(z.string()).optional(),
  gender: z.enum(GENDERS),
  world: z.enum(WORLDS),
  realm: z.string(),
  realmTier: z.enum(REALM_TIERS),
  rawText: z.string(),
  portraits: z.strictObject({
    default: z.array(portraitAssetSchema),
    female: z.array(portraitAssetSchema),
    special: z.array(portraitAssetSchema),
  }),
});

const characterRecordSchema = characterRecordBaseSchema;

const datasetIndexStatsSchema = z.object({
  sourceEntries: nonNegativeSafeIntegerSchema,
  characterCount: nonNegativeSafeIntegerSchema,
  imageCount: nonNegativeSafeIntegerSchema,
  excludedEntries: nonNegativeSafeIntegerSchema,
  namelessCount: nonNegativeSafeIntegerSchema,
  missingGenderCount: nonNegativeSafeIntegerSchema,
  missingRealmCount: nonNegativeSafeIntegerSchema,
  missingImageCount: nonNegativeSafeIntegerSchema,
  femalePortraitVariantCount: nonNegativeSafeIntegerSchema.optional(),
});
const datasetIndexCharacterSchema = characterRecordBaseSchema.pick({
  id: true,
  name: true,
  aliases: true,
  realmTier: true,
});
const datasetIndexDataBaseSchema = z.object({
  sourceVersion: concreteVersionSchema,
  generatedAt: canonicalIsoTimestampSchema,
  stats: datasetIndexStatsSchema,
  characters: z.array(datasetIndexCharacterSchema),
});

function addDatasetIndexIssues(
  value: z.infer<typeof datasetIndexDataBaseSchema>,
  context: z.RefinementCtx,
): void {
  if (value.stats.characterCount !== value.characters.length) {
    context.addIssue({
      code: 'custom',
      path: ['stats', 'characterCount'],
      message: 'Character count must match the index entries',
    });
  }
  let previousId = 0;
  for (const [index, character] of value.characters.entries()) {
    if (character.id <= previousId) {
      context.addIssue({
        code: 'custom',
        path: ['characters', index, 'id'],
        message: 'Dataset character ids must be strictly ascending',
      });
    }
    previousId = character.id;
  }
}

const datasetIndexDataSchema = datasetIndexDataBaseSchema.superRefine(addDatasetIndexIssues);
const legacyDatasetIndexSchema = datasetIndexDataBaseSchema.extend({
  schemaVersion: z.literal(2),
}).superRefine(addDatasetIndexIssues);
const currentDatasetIndexSchema = createEnvelopeSchema(
  DATASET_INDEX_SCHEMA_VERSION,
  datasetIndexDataSchema,
);

export const datasetIndexCodec = createVersionedEnvelopeCodec({
  schemaVersion: DATASET_INDEX_SCHEMA_VERSION,
  dataSchema: datasetIndexDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    legacyDatasetIndexSchema,
    currentDatasetIndexSchema,
  ]),
  migrate: (persisted) => persisted.schemaVersion === 2
    ? {
        sourceVersion: persisted.sourceVersion,
        generatedAt: persisted.generatedAt,
        stats: persisted.stats,
        characters: persisted.characters,
      }
    : persisted.data,
});

export const datasetCharacterDataSchema = z.object({
  sourceVersion: concreteVersionSchema,
  character: characterRecordSchema,
});
const currentDatasetCharacterSchema = createEnvelopeSchema(
  DATASET_CHARACTER_SCHEMA_VERSION,
  datasetCharacterDataSchema,
);

export const datasetCharacterCodec = createVersionedEnvelopeCodec({
  schemaVersion: DATASET_CHARACTER_SCHEMA_VERSION,
  dataSchema: datasetCharacterDataSchema,
  persistedSchema: currentDatasetCharacterSchema,
  migrate: (persisted) => persisted.data,
});

const loreCategorySchema = z.enum(LORE_CATEGORIES);
const loreStatsSchema = z.object({
  sourceEntries: nonNegativeSafeIntegerSchema,
  loreCount: nonNegativeSafeIntegerSchema,
  byCategory: z.record(loreCategorySchema, nonNegativeSafeIntegerSchema),
});
const loreIndexEntrySchema = z.object({
  id: nonNegativeSafeIntegerSchema,
  category: loreCategorySchema,
  title: z.string(),
  keys: z.array(z.string()),
  searchText: z.string(),
});
const datasetLoreIndexDataBaseSchema = z.object({
  sourceVersion: concreteVersionSchema,
  generatedAt: canonicalIsoTimestampSchema,
  stats: loreStatsSchema,
  entries: z.array(loreIndexEntrySchema),
});

function addLoreIndexIssues(
  value: z.infer<typeof datasetLoreIndexDataBaseSchema>,
  context: z.RefinementCtx,
): void {
  if (value.stats.loreCount !== value.entries.length) {
    context.addIssue({
      code: 'custom',
      path: ['stats', 'loreCount'],
      message: 'Lore count must match the index entries',
    });
  }
}

const datasetLoreIndexDataSchema = datasetLoreIndexDataBaseSchema.superRefine(addLoreIndexIssues);
const legacyDatasetLoreIndexSchema = datasetLoreIndexDataBaseSchema.extend({
  schemaVersion: z.literal(1),
}).superRefine(addLoreIndexIssues);
const currentDatasetLoreIndexSchema = createEnvelopeSchema(
  DATASET_LORE_INDEX_SCHEMA_VERSION,
  datasetLoreIndexDataSchema,
);

export const datasetLoreIndexCodec = createVersionedEnvelopeCodec({
  schemaVersion: DATASET_LORE_INDEX_SCHEMA_VERSION,
  dataSchema: datasetLoreIndexDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    legacyDatasetLoreIndexSchema,
    currentDatasetLoreIndexSchema,
  ]),
  migrate: (persisted) => persisted.schemaVersion === 1
    ? {
        sourceVersion: persisted.sourceVersion,
        generatedAt: persisted.generatedAt,
        stats: persisted.stats,
        entries: persisted.entries,
      }
    : persisted.data,
});

const loreRecordSchema = z.object({
  id: nonNegativeSafeIntegerSchema,
  category: loreCategorySchema,
  title: z.string(),
  keys: z.array(z.string()),
  enabled: z.boolean(),
  sourceComment: z.string(),
  rawText: z.string(),
});
const datasetLoreFileDataSchema = z.object({
  sourceVersion: concreteVersionSchema,
  entry: loreRecordSchema,
});
const legacyDatasetLoreFileSchema = datasetLoreFileDataSchema.extend({
  schemaVersion: z.literal(1),
});
const currentDatasetLoreFileSchema = createEnvelopeSchema(
  DATASET_LORE_FILE_SCHEMA_VERSION,
  datasetLoreFileDataSchema,
);

export const datasetLoreFileCodec = createVersionedEnvelopeCodec({
  schemaVersion: DATASET_LORE_FILE_SCHEMA_VERSION,
  dataSchema: datasetLoreFileDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    legacyDatasetLoreFileSchema,
    currentDatasetLoreFileSchema,
  ]),
  migrate: (persisted) => persisted.schemaVersion === 1
    ? { sourceVersion: persisted.sourceVersion, entry: persisted.entry }
    : persisted.data,
});

const fortuneCategoryIdSchema = z.enum([
  'true',
  'restricted',
  'female',
  'neutral',
  'male',
  'heavy-female',
  'heavy',
]);
const fortuneSourcePoolSchema = z.enum([
  'trueFortunePresets',
  'restrictedFortunePresets',
  'femaleEroPresets',
  'neutralEroPresets',
  'maleEroPresets',
  'heavyEroFemalePresets',
  'heavyEroPresets',
]);
const fortuneStatsSchema = z.object({
  fortuneCount: nonNegativeSafeIntegerSchema,
  byCategory: z.record(fortuneCategoryIdSchema, nonNegativeSafeIntegerSchema),
});
const fortuneCategorySummarySchema = z.object({
  id: fortuneCategoryIdSchema,
  label: z.string(),
  count: nonNegativeSafeIntegerSchema,
});
const fortuneRecordSchema = z.object({
  id: nonNegativeSafeIntegerSchema,
  category: fortuneCategoryIdSchema,
  categoryLabel: z.string(),
  sourcePool: fortuneSourcePoolSchema,
  name: z.string(),
  description: z.string(),
});
const datasetFortuneIndexDataBaseSchema = z.object({
  sourceVersion: concreteVersionSchema,
  generatedAt: canonicalIsoTimestampSchema,
  stats: fortuneStatsSchema,
  categories: z.array(fortuneCategorySummarySchema),
  fortunes: z.array(fortuneRecordSchema),
});

function addFortuneIndexIssues(
  value: z.infer<typeof datasetFortuneIndexDataBaseSchema>,
  context: z.RefinementCtx,
): void {
  if (value.stats.fortuneCount !== value.fortunes.length) {
    context.addIssue({
      code: 'custom',
      path: ['stats', 'fortuneCount'],
      message: 'Fortune count must match the records',
    });
  }
}

const datasetFortuneIndexDataSchema = datasetFortuneIndexDataBaseSchema.superRefine(addFortuneIndexIssues);
const legacyDatasetFortuneIndexSchema = datasetFortuneIndexDataBaseSchema.extend({
  schemaVersion: z.literal(1),
}).superRefine(addFortuneIndexIssues);
const currentDatasetFortuneIndexSchema = createEnvelopeSchema(
  DATASET_FORTUNE_INDEX_SCHEMA_VERSION,
  datasetFortuneIndexDataSchema,
);

export const datasetFortuneIndexCodec = createVersionedEnvelopeCodec({
  schemaVersion: DATASET_FORTUNE_INDEX_SCHEMA_VERSION,
  dataSchema: datasetFortuneIndexDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    legacyDatasetFortuneIndexSchema,
    currentDatasetFortuneIndexSchema,
  ]),
  migrate: (persisted) => persisted.schemaVersion === 1
    ? {
        sourceVersion: persisted.sourceVersion,
        generatedAt: persisted.generatedAt,
        stats: persisted.stats,
        categories: persisted.categories,
        fortunes: persisted.fortunes,
      }
    : persisted.data,
});

const changelogPortraitSchema = z.object({
  url: z.string().min(1),
  width: positiveSafeIntegerSchema.optional(),
  height: positiveSafeIntegerSchema.optional(),
  blurDataURL: z.string().regex(/^data:image\/webp;base64,/u).optional(),
}).superRefine((portrait, context) => {
  if ((portrait.width === undefined) !== (portrait.height === undefined)) {
    context.addIssue({
      code: 'custom',
      path: portrait.width === undefined ? ['width'] : ['height'],
      message: 'Portrait width and height must be provided together',
    });
  }
});
const legacyChangelogAddedItemSchema = z.object({
  name: z.string(),
  gender: z.string(),
  realm: z.string(),
  realmTier: z.string(),
  affiliation: z.string(),
  imageThumb: z.string(),
  imageThumbSize: characterImageSizeSchema.optional(),
});
const changelogRemovedItemSchema = z.object({ name: z.string() });
const changelogSettingChangeSchema = z.object({
  field: z.string(),
  oldValue: z.string(),
  newValue: z.string(),
});
const legacyChangelogUpdatedItemSchema = z.object({
  name: z.string(),
  image: z.object({
    oldThumb: z.string(),
    oldThumbSize: characterImageSizeSchema.optional(),
    newThumb: z.string(),
    newThumbSize: characterImageSizeSchema.optional(),
  }).optional(),
  settings: z.array(changelogSettingChangeSchema),
  textUpdatedFields: z.array(z.string()),
  gender: z.string(),
  realm: z.string(),
  realmTier: z.string(),
  affiliation: z.string(),
  imageThumb: z.string(),
  imageThumbSize: characterImageSizeSchema.optional(),
});
const legacyCatalogChangelogEntrySchema = z.object({
  version: concreteVersionSchema,
  label: z.string(),
  added: z.array(legacyChangelogAddedItemSchema),
  removed: z.array(changelogRemovedItemSchema),
  updated: z.array(legacyChangelogUpdatedItemSchema),
});
const legacyCatalogChangelogDataSchema = z.object({
  entries: z.array(legacyCatalogChangelogEntrySchema),
});
const changelogAddedItemSchema = legacyChangelogAddedItemSchema.omit({
  imageThumb: true,
  imageThumbSize: true,
}).extend({
  portrait: changelogPortraitSchema,
});
const changelogUpdatedItemSchema = legacyChangelogUpdatedItemSchema.omit({
  image: true,
  imageThumb: true,
  imageThumbSize: true,
}).extend({
  image: z.object({
    oldPortrait: changelogPortraitSchema,
    newPortrait: changelogPortraitSchema,
  }).optional(),
  portrait: changelogPortraitSchema,
});
const catalogChangelogEntrySchema = z.object({
  version: concreteVersionSchema,
  label: z.string(),
  added: z.array(changelogAddedItemSchema),
  removed: z.array(changelogRemovedItemSchema),
  updated: z.array(changelogUpdatedItemSchema),
});
const catalogChangelogDataSchema = z.object({
  entries: z.array(catalogChangelogEntrySchema),
});
const legacyCatalogChangelogV1Schema = createUnversionedLegacySchema(
  z.array(legacyCatalogChangelogEntrySchema),
);
const legacyCatalogChangelogV2Schema = createEnvelopeSchema(
  2,
  legacyCatalogChangelogDataSchema,
);
const currentCatalogChangelogSchema = createEnvelopeSchema(
  CATALOG_CHANGELOG_SCHEMA_VERSION,
  catalogChangelogDataSchema,
);

function migrateLegacyChangelogPortrait(
  url: string,
  size: z.infer<typeof characterImageSizeSchema> | undefined,
): z.infer<typeof changelogPortraitSchema> {
  return {
    url,
    ...(size ? { width: size.width, height: size.height } : {}),
  };
}

function migrateLegacyCatalogChangelogEntry(
  entry: z.infer<typeof legacyCatalogChangelogEntrySchema>,
): z.infer<typeof catalogChangelogEntrySchema> {
  return {
    version: entry.version,
    label: entry.label,
    added: entry.added.map((character) => ({
      name: character.name,
      gender: character.gender,
      realm: character.realm,
      realmTier: character.realmTier,
      affiliation: character.affiliation,
      portrait: migrateLegacyChangelogPortrait(
        character.imageThumb,
        character.imageThumbSize,
      ),
    })),
    removed: entry.removed,
    updated: entry.updated.map((character) => ({
      name: character.name,
      ...(character.image
        ? {
            image: {
              oldPortrait: migrateLegacyChangelogPortrait(
                character.image.oldThumb,
                character.image.oldThumbSize,
              ),
              newPortrait: migrateLegacyChangelogPortrait(
                character.image.newThumb,
                character.image.newThumbSize,
              ),
            },
          }
        : {}),
      settings: character.settings,
      textUpdatedFields: character.textUpdatedFields,
      gender: character.gender,
      realm: character.realm,
      realmTier: character.realmTier,
      affiliation: character.affiliation,
      portrait: migrateLegacyChangelogPortrait(
        character.imageThumb,
        character.imageThumbSize,
      ),
    })),
  };
}

export const catalogChangelogCodec = createVersionedEnvelopeCodec({
  schemaVersion: CATALOG_CHANGELOG_SCHEMA_VERSION,
  dataSchema: catalogChangelogDataSchema,
  persistedSchema: z.union([
    legacyCatalogChangelogV1Schema,
    legacyCatalogChangelogV2Schema,
    currentCatalogChangelogSchema,
  ]),
  migrate: (persisted) => {
    if (Array.isArray(persisted)) {
      return { entries: persisted.map(migrateLegacyCatalogChangelogEntry) };
    }
    if (persisted.schemaVersion === 2) {
      return {
        entries: persisted.data.entries.map(migrateLegacyCatalogChangelogEntry),
      };
    }
    return persisted.data;
  },
});

export type DatasetIndex = z.infer<typeof datasetIndexDataSchema>;
export type DatasetCharacterFile = z.infer<typeof datasetCharacterDataSchema>;
export type DatasetLoreIndex = z.infer<typeof datasetLoreIndexDataSchema>;
export type DatasetLoreFile = z.infer<typeof datasetLoreFileDataSchema>;
export type DatasetFortuneIndex = z.infer<typeof datasetFortuneIndexDataSchema>;
export type CatalogChangelogPortrait = z.infer<typeof changelogPortraitSchema>;
export type CatalogChangelogArtifactEntry = z.infer<typeof catalogChangelogEntrySchema>;
export type CatalogChangelogUpdatedItem = z.infer<typeof changelogUpdatedItemSchema>;
export type CatalogChangelogSettingChange = z.infer<typeof changelogSettingChangeSchema>;
