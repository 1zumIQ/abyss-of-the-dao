import {
  createCurrentVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { characterRecordSchema, characterStatsSchema } from '@daoyuan/content/character/domain/contracts';
import { fortuneCatalogSchema } from '@daoyuan/content/fortune/domain/contracts';
import { loreIndexEntrySchema, loreRecordSchema, loreStatsSchema } from '@daoyuan/content/lore/domain/contracts';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { canonicalIsoTimestampSchema } from '@daoyuan/schema/text';
import * as z from 'zod';

export const DATASET_INDEX_SCHEMA_VERSION = 3 as const;
export const DATASET_CHARACTER_SCHEMA_VERSION = 5 as const;
export const DATASET_LORE_INDEX_SCHEMA_VERSION = 2 as const;
export const DATASET_LORE_FILE_SCHEMA_VERSION = 3 as const;
export const DATASET_FORTUNE_INDEX_SCHEMA_VERSION = 3 as const;
export const CATALOG_CHANGELOG_SCHEMA_VERSION = 3 as const;

const positiveSafeIntegerSchema = z.number().int().safe().positive();
const concreteVersionSchema = z.enum(REGISTERED_VERSION_KEYS);
const datasetIndexCharacterSchema = characterRecordSchema.pick({
  id: true,
  name: true,
  aliases: true,
  realmTier: true,
});
const datasetIndexDataBaseSchema = z.object({
  sourceVersion: concreteVersionSchema,
  generatedAt: canonicalIsoTimestampSchema,
  stats: characterStatsSchema,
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

const datasetCharacterDataSchema = z.object({
  sourceVersion: concreteVersionSchema,
  character: characterRecordSchema,
});
export const datasetCharacterCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: DATASET_CHARACTER_SCHEMA_VERSION,
  dataSchema: datasetCharacterDataSchema,
});

const datasetLoreIndexDataBaseSchema = z.object({
  sourceVersion: concreteVersionSchema,
  generatedAt: canonicalIsoTimestampSchema,
  stats: loreStatsSchema,
  entries: z.array(loreIndexEntrySchema.extend({ searchText: z.string() })),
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

const datasetLoreFileDataSchema = z.object({
  sourceVersion: concreteVersionSchema,
  entry: loreRecordSchema,
});
export const datasetLoreFileCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: DATASET_LORE_FILE_SCHEMA_VERSION,
  dataSchema: datasetLoreFileDataSchema,
});

const datasetFortuneIndexDataBaseSchema = z.object({
  sourceVersion: concreteVersionSchema,
  generatedAt: canonicalIsoTimestampSchema,
  ...fortuneCatalogSchema.shape,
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
