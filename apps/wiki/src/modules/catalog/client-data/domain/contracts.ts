import { datasetCharacterDataSchema } from '@daoyuan/catalog-data/artifacts';
import { LORE_CATEGORIES } from '@daoyuan/catalog/lore/domain';
import {
  PUBLISHED_VERSION_KEYS,
  type VersionKey,
} from '@daoyuan/catalog/versioning';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const FORTUNE_DESCRIPTIONS_SCHEMA_VERSION = 1 as const;
export const MODAL_CHARACTER_ASSET_SCHEMA_VERSION = 1 as const;
export const MODAL_LINKS_ASSET_SCHEMA_VERSION = 1 as const;
export const WIKI_CATALOG_PROJECTION_REVISION_HEADER =
  'X-Daoyuan-Catalog-Revision';
export const WIKI_CATALOG_RESPONSE_MAX_BYTES = 2 * 1_024 * 1_024;

const publishedVersionSchema = z.enum(PUBLISHED_VERSION_KEYS);
const canonicalIsoTimestampSchema = z.string().refine((value) => {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}, { message: 'Expected a canonical ISO timestamp' });
const catalogRecordIdSchema = z.number().int().safe().nonnegative();
const CATALOG_PROJECTION_MAX_RECORDS = 4_096;
const CATALOG_PROJECTION_MAX_TEXT_LENGTH = 64 * 1_024;
const CATALOG_PROJECTION_MAX_TOTAL_TEXT_LENGTH = 512 * 1_024;

function addUniqueIdIssues(
  entries: readonly Readonly<{ id: number }>[],
  path: string,
  context: z.RefinementCtx,
): void {
  const ids = new Set<number>();
  for (const [index, entry] of entries.entries()) {
    if (ids.has(entry.id)) {
      context.addIssue({
        code: 'custom',
        path: [path, index, 'id'],
        message: 'Catalog projection ids must be unique',
      });
    }
    ids.add(entry.id);
  }
}

function addTotalTextLengthIssue(
  values: readonly string[],
  path: string,
  context: z.RefinementCtx,
): void {
  const totalLength = values.reduce(
    (length, value) => length + value.length,
    0,
  );
  if (totalLength > CATALOG_PROJECTION_MAX_TOTAL_TEXT_LENGTH) {
    context.addIssue({
      code: 'custom',
      path: [path],
      message: 'Catalog projection text budget exceeded',
    });
  }
}

const fortuneDescriptionEntrySchema = z.object({
  id: catalogRecordIdSchema,
  description: z.string().max(CATALOG_PROJECTION_MAX_TEXT_LENGTH),
});
const fortuneDescriptionsDataSchema = z.object({
  sourceVersion: publishedVersionSchema,
  generatedAt: canonicalIsoTimestampSchema,
  descriptions: z.array(fortuneDescriptionEntrySchema).max(
    CATALOG_PROJECTION_MAX_RECORDS,
  ),
}).superRefine((value, context) => {
  addUniqueIdIssues(value.descriptions, 'descriptions', context);
  addTotalTextLengthIssue(
    value.descriptions.map((entry) => entry.description),
    'descriptions',
    context,
  );
});
const fortuneDescriptionsEnvelopeSchema = createEnvelopeSchema(
  FORTUNE_DESCRIPTIONS_SCHEMA_VERSION,
  fortuneDescriptionsDataSchema,
);

export const fortuneDescriptionsCodec = createVersionedEnvelopeCodec({
  schemaVersion: FORTUNE_DESCRIPTIONS_SCHEMA_VERSION,
  dataSchema: fortuneDescriptionsDataSchema,
  persistedSchema: fortuneDescriptionsEnvelopeSchema,
  migrate: (persisted) => persisted.data,
});

export type FortuneDescriptionEntry = z.infer<typeof fortuneDescriptionEntrySchema>;
export type FortuneDescriptionsData = z.infer<typeof fortuneDescriptionsDataSchema>;

const modalCharacterAssetDataSchema = datasetCharacterDataSchema.extend({
  sourceVersion: publishedVersionSchema,
  generatedAt: canonicalIsoTimestampSchema,
  versionsWithCharacter: z.array(publishedVersionSchema).max(
    PUBLISHED_VERSION_KEYS.length,
  ),
}).superRefine((value, context) => {
  if (!value.versionsWithCharacter.includes(value.sourceVersion)) {
    context.addIssue({
      code: 'custom',
      path: ['versionsWithCharacter'],
      message: 'Modal character availability must include its source version',
    });
  }
  if (new Set(value.versionsWithCharacter).size !== value.versionsWithCharacter.length) {
    context.addIssue({
      code: 'custom',
      path: ['versionsWithCharacter'],
      message: 'Modal character availability must be unique',
    });
  }
});
const modalCharacterAssetEnvelopeSchema = createEnvelopeSchema(
  MODAL_CHARACTER_ASSET_SCHEMA_VERSION,
  modalCharacterAssetDataSchema,
);

export const modalCharacterAssetCodec = createVersionedEnvelopeCodec({
  schemaVersion: MODAL_CHARACTER_ASSET_SCHEMA_VERSION,
  dataSchema: modalCharacterAssetDataSchema,
  persistedSchema: modalCharacterAssetEnvelopeSchema,
  migrate: (persisted) => persisted.data,
});

const modalCharacterNavigationEntrySchema = z.strictObject({
  id: catalogRecordIdSchema,
  name: z.string().min(1).max(CATALOG_PROJECTION_MAX_TEXT_LENGTH),
  aliases: z.array(z.string().max(CATALOG_PROJECTION_MAX_TEXT_LENGTH)),
});
const modalLoreLinkEntrySchema = z.strictObject({
  id: catalogRecordIdSchema,
  category: z.enum(LORE_CATEGORIES),
  title: z.string().min(1).max(CATALOG_PROJECTION_MAX_TEXT_LENGTH),
  keys: z.array(z.string().max(CATALOG_PROJECTION_MAX_TEXT_LENGTH)),
});
const modalLinksAssetDataSchema = z.strictObject({
  sourceVersion: publishedVersionSchema,
  generatedAt: canonicalIsoTimestampSchema,
  charactersForNavigation: z.array(modalCharacterNavigationEntrySchema).max(
    CATALOG_PROJECTION_MAX_RECORDS,
  ),
  loreEntriesForLinks: z.array(modalLoreLinkEntrySchema).max(
    CATALOG_PROJECTION_MAX_RECORDS,
  ),
}).superRefine((value, context) => {
  addUniqueIdIssues(value.charactersForNavigation, 'charactersForNavigation', context);
  addUniqueIdIssues(value.loreEntriesForLinks, 'loreEntriesForLinks', context);
  addTotalTextLengthIssue([
    ...value.charactersForNavigation.flatMap((entry) => [entry.name, ...entry.aliases]),
    ...value.loreEntriesForLinks.flatMap((entry) => [entry.title, ...entry.keys]),
  ], 'links', context);
});
const modalLinksAssetEnvelopeSchema = createEnvelopeSchema(
  MODAL_LINKS_ASSET_SCHEMA_VERSION,
  modalLinksAssetDataSchema,
);

export const modalLinksAssetCodec = createVersionedEnvelopeCodec({
  schemaVersion: MODAL_LINKS_ASSET_SCHEMA_VERSION,
  dataSchema: modalLinksAssetDataSchema,
  persistedSchema: modalLinksAssetEnvelopeSchema,
  migrate: (persisted) => persisted.data,
});

export type ModalCharacterAssetData = z.infer<typeof modalCharacterAssetDataSchema>;
export type ModalLinksAssetData = z.infer<typeof modalLinksAssetDataSchema>;

export type WikiCatalogAssetReference = Readonly<{
  pathname: string;
  identity: Readonly<{
    sourceVersion: VersionKey;
    generatedAt: string;
    revision: `sha256:${string}`;
  }>;
}>;

function revisionDigest(revision: `sha256:${string}`): string {
  const match = /^sha256:([a-f0-9]{64})$/u.exec(revision);
  if (!match) throw new Error('Invalid Wiki catalog asset revision');
  return match[1];
}

export function modalCharacterAssetPath(
  version: VersionKey,
  characterId: number,
  revision: `sha256:${string}`,
): string {
  if (!Number.isSafeInteger(characterId) || characterId < 0) {
    throw new Error('Invalid modal character asset id');
  }
  return `/_daoyuan/catalog-modal/${version}/characters/${characterId}.${revisionDigest(revision)}.json`;
}

export function modalLinksAssetPath(
  version: VersionKey,
  revision: `sha256:${string}`,
): string {
  return `/_daoyuan/catalog-modal/${version}/links.${revisionDigest(revision)}.json`;
}

function revisionQuery(revision: string): string {
  return `revision=${encodeURIComponent(revision)}`;
}

export function fortuneDescriptionsPath(
  version: VersionKey,
  revision: string,
): string {
  return `/api/v1/catalog/${version}/fortunes/descriptions?${revisionQuery(revision)}`;
}
