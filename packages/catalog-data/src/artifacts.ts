import {
  createCurrentVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import {
  characterRecordSchema,
} from '@daoyuan/catalog/character/domain/contracts';
import { LORE_CATEGORIES } from '@daoyuan/catalog/lore/domain';
import { managedImageSchema } from '@daoyuan/catalog/images';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import { z } from 'zod';

export const DATASET_INDEX_SCHEMA_VERSION = 3 as const;
export const DATASET_CHARACTER_SCHEMA_VERSION = 5 as const;
export const DATASET_LORE_INDEX_SCHEMA_VERSION = 2 as const;
export const DATASET_LORE_FILE_SCHEMA_VERSION = 3 as const;
export const DATASET_FORTUNE_INDEX_SCHEMA_VERSION = 2 as const;
export const CATALOG_CHANGELOG_SCHEMA_VERSION = 3 as const;

const positiveSafeIntegerSchema = z.number().int().safe().positive();
const nonNegativeSafeIntegerSchema = z.number().int().safe().nonnegative();
const concreteVersionSchema = z.enum(REGISTERED_VERSION_KEYS);
const canonicalIsoTimestampSchema = z.string().refine((value) => {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}, { message: 'Expected a canonical ISO timestamp' });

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
const datasetIndexCharacterSchema = characterRecordSchema.pick({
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
export const datasetIndexCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: DATASET_INDEX_SCHEMA_VERSION,
  dataSchema: datasetIndexDataSchema,
});

export const datasetCharacterDataSchema = z.object({
  sourceVersion: concreteVersionSchema,
  character: characterRecordSchema,
});
export const datasetCharacterCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: DATASET_CHARACTER_SCHEMA_VERSION,
  dataSchema: datasetCharacterDataSchema,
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
export const datasetLoreIndexCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: DATASET_LORE_INDEX_SCHEMA_VERSION,
  dataSchema: datasetLoreIndexDataSchema,
});

const loreRecordSchema = z.object({
  id: nonNegativeSafeIntegerSchema,
  category: loreCategorySchema,
  title: z.string(),
  keys: z.array(z.string()),
  enabled: z.boolean(),
  sourceComment: z.string(),
  rawText: z.string(),
  images: z.array(managedImageSchema),
});
const datasetLoreFileDataSchema = z.object({
  sourceVersion: concreteVersionSchema,
  entry: loreRecordSchema,
});
export const datasetLoreFileCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: DATASET_LORE_FILE_SCHEMA_VERSION,
  dataSchema: datasetLoreFileDataSchema,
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
export const datasetFortuneIndexCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: DATASET_FORTUNE_INDEX_SCHEMA_VERSION,
  dataSchema: datasetFortuneIndexDataSchema,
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
const changelogAddedItemSchema = z.object({
  name: z.string(),
  gender: z.string(),
  realm: z.string(),
  realmTier: z.string(),
  affiliation: z.string(),
  portrait: changelogPortraitSchema,
});
const changelogRemovedItemSchema = z.object({ name: z.string() });
const changelogSettingChangeSchema = z.object({
  field: z.string(),
  oldValue: z.string(),
  newValue: z.string(),
});
const changelogUpdatedItemSchema = z.object({
  name: z.string(),
  settings: z.array(changelogSettingChangeSchema),
  textUpdatedFields: z.array(z.string()),
  gender: z.string(),
  realm: z.string(),
  realmTier: z.string(),
  affiliation: z.string(),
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
export const catalogChangelogCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: CATALOG_CHANGELOG_SCHEMA_VERSION,
  dataSchema: catalogChangelogDataSchema,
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
