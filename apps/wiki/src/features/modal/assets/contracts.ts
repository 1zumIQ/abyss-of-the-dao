import {
  MODAL_ASSET_SCHEMA_VERSION,
  wikiModalAssetCodecV4,
  type WikiModalAssetDataV4,
} from '@daoyuan/content/modal/asset';
import { LORE_CATEGORIES } from '@daoyuan/content/lore/domain';
import {
  PUBLISHED_VERSION_KEYS,
  type VersionKey,
} from '@daoyuan/content/versioning';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import {
  CATALOG_PROJECTION_MAX_RECORDS,
  CATALOG_PROJECTION_MAX_TEXT_LENGTH,
  addTotalTextLengthIssue,
  addUniqueIdIssues,
  catalogRecordIdSchema,
  publishedVersionSchema,
} from '@/shared/catalog/projection-contracts';

export const MODAL_CHARACTER_ASSET_SCHEMA_VERSION = MODAL_ASSET_SCHEMA_VERSION;
const MODAL_LINKS_ASSET_SCHEMA_VERSION = 2 as const;
export const MODAL_ASSETS_MANIFEST_SCHEMA_VERSION = 2 as const;

export const modalCharacterAssetCodec = wikiModalAssetCodecV4;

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
export const modalLinksAssetCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: MODAL_LINKS_ASSET_SCHEMA_VERSION,
  dataSchema: modalLinksAssetDataSchema,
});

export type ModalCharacterAssetData = WikiModalAssetDataV4;
export type ModalLinksAssetData = z.infer<typeof modalLinksAssetDataSchema>;

/**
 * A Modal asset is either a deployment asset or, on published Datasets, a
 * route whose URL pins the catalog (character) or the Dataset manifest
 * (links) it was projected from.
 */
const MODAL_ASSET_PATHNAME = new RegExp([
  String.raw`^(?:\/_daoyuan\/catalog-modal\/v\d+\/(?:characters\/\d+|links)`,
  String.raw`|\/api\/v1\/catalog\/modal\/(?:characters\/[a-f0-9]{64}\/v\d+\/\d+|links\/[a-f0-9]{64}\/v\d+))`,
  String.raw`\.[a-f0-9]{64}\.json$`,
].join(''), 'u');

export const wikiCatalogAssetReferenceSchema = z.object({
  pathname: z.string().regex(MODAL_ASSET_PATHNAME),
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
    /** The aliases of the latest version that has the character. */
    aliases?: readonly string[];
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

const PUBLISHED_MODAL_ASSET_PREFIX = '/api/v1/catalog/modal';
const PIN_PATTERN = /^[a-f0-9]{64}$/u;

function requirePin(pin: string): string {
  if (!PIN_PATTERN.test(pin)) throw new Error('Invalid published Modal asset pin');
  return pin;
}

/** A character asset projected from one published catalog revision. */
export function publishedModalCharacterAssetPath(
  catalogRevision: string,
  version: VersionKey,
  characterId: number,
  revision: `sha256:${string}`,
): string {
  if (!Number.isSafeInteger(characterId) || characterId < 0) {
    throw new Error('Invalid modal character asset id');
  }
  return `${PUBLISHED_MODAL_ASSET_PREFIX}/characters/${requirePin(catalogRevision)}/${version}/${characterId}.${revisionDigest(revision)}.json`;
}

/** A links asset projected from one published Dataset manifest revision. */
export function publishedModalLinksAssetPath(
  manifestRevision: string,
  version: VersionKey,
  revision: `sha256:${string}`,
): string {
  return `${PUBLISHED_MODAL_ASSET_PREFIX}/links/${requirePin(manifestRevision)}/${version}.${revisionDigest(revision)}.json`;
}
