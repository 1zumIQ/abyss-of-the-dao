import {
  characterRecordSchema,
  characterRecordV4Schema,
  migrateCharacterRecordV4,
} from '@daoyuan/catalog/character/domain/contracts';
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
export const MODAL_CHARACTER_ASSET_SCHEMA_VERSION = 3 as const;
export const MODAL_LINKS_ASSET_SCHEMA_VERSION = 2 as const;
export const MODAL_ASSETS_MANIFEST_SCHEMA_VERSION = 2 as const;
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

function addModalCharacterAvailabilityIssues(
  value: { sourceVersion: VersionKey; versionsWithCharacter: VersionKey[] },
  context: z.RefinementCtx,
): void {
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
}

const modalCharacterAssetDataSchema = z.strictObject({
  sourceVersion: publishedVersionSchema,
  character: characterRecordSchema,
  versionsWithCharacter: z.array(publishedVersionSchema).max(
    PUBLISHED_VERSION_KEYS.length,
  ),
}).superRefine(addModalCharacterAvailabilityIssues);
// v1 carried generatedAt; v1 and v2 also embedded Character v4 portraits.
// Current assets are timestamp-free and embed Character v5 ordered images.
function withoutGeneratedAt<Data extends Record<string, unknown>>(
  data: Data,
): Omit<Data, 'generatedAt'> {
  const { generatedAt, ...rest } = data;
  void generatedAt;
  return rest;
}
const legacyModalCharacterAssetDataShape = {
  sourceVersion: publishedVersionSchema,
  character: characterRecordV4Schema,
  versionsWithCharacter: z.array(publishedVersionSchema).max(
    PUBLISHED_VERSION_KEYS.length,
  ),
};
const legacyModalCharacterAssetDataSchemaV2 = z.strictObject(
  legacyModalCharacterAssetDataShape,
).superRefine(addModalCharacterAvailabilityIssues);
const legacyModalCharacterAssetDataSchemaV1 = z.strictObject({
  ...legacyModalCharacterAssetDataShape,
  generatedAt: canonicalIsoTimestampSchema,
}).superRefine(addModalCharacterAvailabilityIssues);
const modalCharacterAssetEnvelopeSchema = createEnvelopeSchema(
  MODAL_CHARACTER_ASSET_SCHEMA_VERSION,
  modalCharacterAssetDataSchema,
);
const legacyModalCharacterAssetEnvelopeSchemaV2 = createEnvelopeSchema(
  2 as const,
  legacyModalCharacterAssetDataSchemaV2,
);
const legacyModalCharacterAssetEnvelopeSchemaV1 = createEnvelopeSchema(
  1 as const,
  legacyModalCharacterAssetDataSchemaV1,
);

export const modalCharacterAssetCodec = createVersionedEnvelopeCodec({
  schemaVersion: MODAL_CHARACTER_ASSET_SCHEMA_VERSION,
  dataSchema: modalCharacterAssetDataSchema,
  persistedSchema: z.union([
    modalCharacterAssetEnvelopeSchema,
    legacyModalCharacterAssetEnvelopeSchemaV2,
    legacyModalCharacterAssetEnvelopeSchemaV1,
  ]),
  migrate: (persisted) => persisted.schemaVersion === MODAL_CHARACTER_ASSET_SCHEMA_VERSION
    ? persisted.data
    : {
        ...withoutGeneratedAt(persisted.data),
        character: migrateCharacterRecordV4(persisted.data.character),
      },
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
// v1 carried generatedAt; see modalCharacterAssetDataSchema for why it is gone.
const legacyModalLinksAssetDataSchema = modalLinksAssetDataSchema.extend({
  generatedAt: canonicalIsoTimestampSchema,
});
const modalLinksAssetEnvelopeSchema = createEnvelopeSchema(
  MODAL_LINKS_ASSET_SCHEMA_VERSION,
  modalLinksAssetDataSchema,
);
const legacyModalLinksAssetEnvelopeSchema = createEnvelopeSchema(
  1 as const,
  legacyModalLinksAssetDataSchema,
);

export const modalLinksAssetCodec = createVersionedEnvelopeCodec({
  schemaVersion: MODAL_LINKS_ASSET_SCHEMA_VERSION,
  dataSchema: modalLinksAssetDataSchema,
  persistedSchema: z.union([
    modalLinksAssetEnvelopeSchema,
    legacyModalLinksAssetEnvelopeSchema,
  ]),
  migrate: (persisted) => withoutGeneratedAt(persisted.data),
});

export type ModalCharacterAssetData = z.infer<typeof modalCharacterAssetDataSchema>;
export type ModalLinksAssetData = z.infer<typeof modalLinksAssetDataSchema>;

export const wikiCatalogAssetReferenceSchema = z.object({
  pathname: z.string().regex(
    /^\/_daoyuan\/catalog-modal\/v\d+\/(?:characters\/\d+|links)\.[a-f0-9]{64}\.json$/u,
  ),
  identity: z.object({
    sourceVersion: publishedVersionSchema,
    revision: z.custom<`sha256:${string}`>(
      (value) => typeof value === 'string' && /^sha256:[a-f0-9]{64}$/u.test(value),
      { message: 'Expected a SHA-256 revision' },
    ),
  }),
}).superRefine((value, context) => {
  const digest = value.identity.revision.slice('sha256:'.length);
  if (!value.pathname.endsWith(`.${digest}.json`)) {
    context.addIssue({
      code: 'custom',
      path: ['pathname'],
      message: 'Modal asset pathname must contain its revision digest',
    });
  }
});

export type WikiCatalogAssetReference = z.infer<typeof wikiCatalogAssetReferenceSchema>;
export type ModalCharacterAssetRouteResolution =
  | Readonly<{
    kind: 'found';
    version: VersionKey;
    canonicalName: string;
    matchedBy: 'name' | 'alias';
    characterAsset: WikiCatalogAssetReference;
    linksAsset: WikiCatalogAssetReference;
  }>
  | Readonly<{
    kind: 'missing-in-version';
    version: VersionKey;
    canonicalName: string;
    matchedBy: 'name' | 'alias';
    versionsWithCharacter: VersionKey[];
  }>;

const modalManifestRouteSchema = z.strictObject({
  canonicalName: z.string().min(1).max(CATALOG_PROJECTION_MAX_TEXT_LENGTH),
  versionsWithCharacter: z.array(publishedVersionSchema)
    .min(1)
    .max(PUBLISHED_VERSION_KEYS.length),
});
const modalManifestVersionSchema = z.strictObject({
  linksAsset: wikiCatalogAssetReferenceSchema,
  characters: z.record(
    z.string().min(1).max(CATALOG_PROJECTION_MAX_TEXT_LENGTH),
    wikiCatalogAssetReferenceSchema,
  ),
  aliases: z.record(
    z.string().min(1).max(CATALOG_PROJECTION_MAX_TEXT_LENGTH),
    z.string().min(1).max(CATALOG_PROJECTION_MAX_TEXT_LENGTH),
  ),
});

export const modalAssetsManifestSchema = z.strictObject({
  schemaVersion: z.literal(MODAL_ASSETS_MANIFEST_SCHEMA_VERSION),
  routes: z.record(
    z.string().min(1).max(CATALOG_PROJECTION_MAX_TEXT_LENGTH),
    modalManifestRouteSchema,
  ),
  versions: z.record(publishedVersionSchema, modalManifestVersionSchema),
}).superRefine((manifest, context) => {
  for (const version of PUBLISHED_VERSION_KEYS) {
    const bucket = manifest.versions[version];
    if (!bucket) {
      context.addIssue({
        code: 'custom',
        path: ['versions', version],
        message: 'Modal manifest must include every published version',
      });
      continue;
    }
    if (bucket.linksAsset.identity.sourceVersion !== version) {
      context.addIssue({
        code: 'custom',
        path: ['versions', version, 'linksAsset'],
        message: 'Modal links asset must match its version bucket',
      });
    }
    for (const [canonicalName, reference] of Object.entries(bucket.characters)) {
      if (!Object.hasOwn(manifest.routes, canonicalName)) {
        context.addIssue({
          code: 'custom',
          path: ['versions', version, 'characters', canonicalName],
          message: 'Modal character asset must reference a canonical character',
        });
      }
      if (reference.identity.sourceVersion !== version) {
        context.addIssue({
          code: 'custom',
          path: ['versions', version, 'characters', canonicalName],
          message: 'Modal character asset must match its version bucket',
        });
      }
    }
    for (const [alias, canonicalName] of Object.entries(bucket.aliases)) {
      if (
        Object.hasOwn(bucket.characters, alias)
        || !Object.hasOwn(bucket.characters, canonicalName)
      ) {
        context.addIssue({
          code: 'custom',
          path: ['versions', version, 'aliases', alias],
          message: 'Modal version alias must resolve to a distinct present character',
        });
      }
      const route = Object.hasOwn(manifest.routes, alias)
        ? manifest.routes[alias]
        : undefined;
      if (!route || !route.versionsWithCharacter.includes(version)) {
        context.addIssue({
          code: 'custom',
          path: ['versions', version, 'aliases', alias],
          message: 'Modal version alias must have matching route availability',
        });
      }
    }
  }
  for (const [routeName, route] of Object.entries(manifest.routes)) {
    if (new Set(route.versionsWithCharacter).size !== route.versionsWithCharacter.length) {
      context.addIssue({
        code: 'custom',
        path: ['routes', routeName, 'versionsWithCharacter'],
        message: 'Modal character versions must be unique',
      });
    }
    for (const version of route.versionsWithCharacter) {
      const bucket = manifest.versions[version];
      const versionCanonicalName = bucket && Object.hasOwn(bucket.characters, routeName)
        ? routeName
        : bucket && Object.hasOwn(bucket.aliases, routeName)
          ? bucket.aliases[routeName]
          : undefined;
      if (
        !versionCanonicalName
        || !bucket
        || !Object.hasOwn(bucket.characters, versionCanonicalName)
      ) {
        context.addIssue({
          code: 'custom',
          path: ['routes', routeName, 'versionsWithCharacter'],
          message: 'Modal route availability must have a version route',
        });
      }
    }
  }
});

export type ModalAssetsManifest = z.infer<typeof modalAssetsManifestSchema>;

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
