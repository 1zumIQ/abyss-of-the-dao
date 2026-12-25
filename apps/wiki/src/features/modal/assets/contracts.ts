import {
  wikiModalAssetCodecV4,
  type WikiModalAssetDataV4,
} from '@daoyuan/content/modal/asset';
import { LORE_CATEGORIES } from '@daoyuan/content/lore/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';
import {
  CATALOG_PROJECTION_MAX_RECORDS,
  CATALOG_PROJECTION_MAX_TEXT_LENGTH,
  addTotalTextLengthIssue,
  addUniqueIdIssues,
  catalogRecordIdSchema,
  publishedVersionSchema,
} from '@/shared/catalog/projection-contracts';

const MODAL_LINKS_ASSET_SCHEMA_VERSION = 2 as const;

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
 * A Modal asset by its route, whose URL pins the catalog (character) or the
 * Dataset manifest (links) it was projected from and carries its revision.
 */
export type WikiCatalogAssetReference = Readonly<{
  pathname: string;
  identity: Readonly<{ sourceVersion: VersionKey; revision: `sha256:${string}` }>;
}>;

export type ModalCharacterAssetRouteResolution =
  | Readonly<{
    kind: 'found';
    version: VersionKey;
    canonicalName: string;
    characterAsset: WikiCatalogAssetReference;
    linksAsset: WikiCatalogAssetReference;
  }>
  | Readonly<{
    kind: 'missing-in-version';
    version: VersionKey;
    canonicalName: string;
    versionsWithCharacter: VersionKey[];
    /** The aliases of the latest version that has the character. */
    aliases?: readonly string[];
  }>;

function revisionDigest(revision: `sha256:${string}`): string {
  const match = /^sha256:([a-f0-9]{64})$/u.exec(revision);
  if (!match) throw new Error('Invalid Wiki catalog asset revision');
  return match[1];
}

const PUBLISHED_MODAL_ASSET_PREFIX = '/api/v1/catalog/modal';
const PIN_PATTERN = /^[a-f0-9]{64}$/u;

function requirePin(pin: string): string {
  if (!PIN_PATTERN.test(pin)) throw new Error('Invalid published Modal asset pin');
  return pin;
}

/**
 * A builtin character asset, named by its version, its character ID and the
 * digest of its bytes alone. The route rebuilds it from the builtin Datasets
 * the current catalog lists, so an unrelated catalog change keeps the URL.
 */
export function publishedModalCharacterAssetPath(
  version: VersionKey,
  characterId: number,
  revision: `sha256:${string}`,
): string {
  if (!Number.isSafeInteger(characterId) || characterId < 0) {
    throw new Error('Invalid modal character asset id');
  }
  return `${PUBLISHED_MODAL_ASSET_PREFIX}/builtin-characters/${version}/${characterId}.${revisionDigest(revision)}.json`;
}

/** A links asset projected from one published Dataset manifest revision. */
export function publishedModalLinksAssetPath(
  manifestRevision: string,
  version: VersionKey,
  revision: `sha256:${string}`,
): string {
  return `${PUBLISHED_MODAL_ASSET_PREFIX}/links/${requirePin(manifestRevision)}/${version}.${revisionDigest(revision)}.json`;
}
