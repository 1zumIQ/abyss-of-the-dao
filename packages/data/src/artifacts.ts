import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
  createSingleVersionEnvelopeCodec,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import {
  characterAffiliations,
  characterCardSummary,
  characterPrimaryPortraitFor,
  hasFemalePortraitVariant,
  hasSpecialPortraitVariant,
} from '@daoyuan/content/character/domain';
import {
  characterRecordSchema,
  characterStatsSchema,
  type CharacterRecord,
  type PortraitAsset,
} from '@daoyuan/content/character/domain/contracts';
import { fortuneCatalogSchema } from '@daoyuan/content/fortune/domain/contracts';
import { loreIndexEntrySchema, loreRecordSchema, loreStatsSchema } from '@daoyuan/content/lore/domain/contracts';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { canonicalIsoTimestampSchema } from '@daoyuan/schema/text';
import * as z from 'zod';

export const DATASET_INDEX_SCHEMA_VERSION = 3 as const;
export const DATASET_CHARACTER_SCHEMA_VERSION = 5 as const;
export const DATASET_LORE_INDEX_SCHEMA_VERSION = 3 as const;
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
  checkCharacterOrder(value, context);
}

function checkCharacterOrder(
  value: Pick<z.infer<typeof datasetIndexDataBaseSchema>, 'characters'>,
  context: z.RefinementCtx,
): void {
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

// The Wiki and these bytes deploy separately, so a reader ignores fields added later.
const avatar = characterRecordSchema.shape.images.element.pick({ url: true, width: true, height: true }).strip();
const portrait = avatar.extend({ blurDataURL: characterRecordSchema.shape.images.element.shape.blurDataURL });
const galleryCharacter = characterRecordSchema.pick({
  id: true, name: true, aliases: true, affiliation: true, affiliations: true,
  gender: true, world: true, realm: true, realmTier: true,
}).extend({
  cardSummary: z.string(),
  portrait: portrait.optional(),
  femalePortrait: avatar.optional(),
  specialPortrait: avatar.optional(),
  weeklyPortraits: z.record(z.string().startsWith('WIKI-'), portrait).optional(),
}).strip();
export type DatasetGalleryCharacter = z.infer<typeof galleryCharacter>;

export const datasetGalleryCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    sourceVersion: concreteVersionSchema,
    characters: z.array(galleryCharacter),
  }).superRefine(checkCharacterOrder),
});

function avatarFields({ url, width, height }: PortraitAsset) {
  return { url, width, height };
}

function portraitFields(image: PortraitAsset) {
  return { ...avatarFields(image), blurDataURL: image.blurDataURL };
}

/** The builtin gallery and ranking fields, before a deployment chooses an asset origin. */
export function projectDatasetGalleryCharacter(character: CharacterRecord): DatasetGalleryCharacter {
  const primary = characterPrimaryPortraitFor(character);
  const female = hasFemalePortraitVariant(character) && characterPrimaryPortraitFor(character, 'female');
  const special = hasSpecialPortraitVariant(character) && characterPrimaryPortraitFor(character, 'special');
  const { id, name, aliases, affiliation, affiliations, gender, world, realm, realmTier } = character;
  const named = characterAffiliations({ affiliation });
  const distinct = affiliations?.length && (
    affiliations.length !== named.length || affiliations.some((faction, i) => faction !== named[i])
  );
  let weeklyPortraits: DatasetGalleryCharacter['weeklyPortraits'];
  for (const image of character.images) {
    for (const tag of image.tags) {
      if (tag.startsWith('WIKI-')) (weeklyPortraits ??= {})[tag] ??= portraitFields(image);
    }
  }
  return {
    id, name, aliases, affiliation, gender, world, realm, realmTier,
    ...(distinct ? { affiliations } : {}),
    cardSummary: characterCardSummary(character),
    ...(primary ? { portrait: portraitFields(primary) } : {}),
    ...(female ? { femalePortrait: avatarFields(female) } : {}),
    ...(special ? { specialPortrait: avatarFields(special) } : {}),
    ...(weeklyPortraits ? { weeklyPortraits } : {}),
  };
}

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
// Retained Wiki Datasets still point at v2. The v3 projection drops its search text.
const datasetLoreIndexV2 = datasetLoreIndexDataBaseSchema.extend({
  entries: z.array(loreIndexEntrySchema.extend({ searchText: z.string() })),
}).superRefine(addLoreIndexIssues);
export const datasetLoreIndexCodec = createVersionedEnvelopeCodec({
  schemaVersion: DATASET_LORE_INDEX_SCHEMA_VERSION,
  dataSchema: datasetLoreIndexDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    createEnvelopeSchema(2, datasetLoreIndexV2),
    createEnvelopeSchema(DATASET_LORE_INDEX_SCHEMA_VERSION, datasetLoreIndexDataSchema),
  ]),
  migrate: ({ data }) => data,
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
