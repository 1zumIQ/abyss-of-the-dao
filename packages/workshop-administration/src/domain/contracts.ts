import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  installableWorkshopEntryKindSchemaAt,
  workshopEntryContentVersionSchema,
} from '@daoyuan/domain/entry-content';
import {
  cardCoreVersionSchema,
} from '@daoyuan/content/versioning/card-identity';
import {
  DAOYUAN_CORE_ID,
  persistedCardManifestEnvelopeSchema,
  sourceContentHashSchema,
  sourceBindingSchemaV1,
} from '@daoyuan/domain/card-manifest';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

export const WorkshopCardManifestAdministrationSchemaVersion = 2 as const;

const entryKindSchema = installableWorkshopEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);

/** The kinds of a core's built-in entries, in the order an Entry Group counts its members. */
export const CARD_MANIFEST_ADMINISTRATION_ENTRY_KINDS = entryKindSchema.options;

const countSchema = z.number().int().nonnegative().safe();
const sourceNameSchema = z.string().min(1).max(256);
const entryIdSchema = z.string().min(1).max(512);

const sourceSchema = z.object({
  catalogVersion: z.string().min(1).max(32),
  formalName: sourceNameSchema,
  aliases: z.array(sourceNameSchema),
  contentHash: sourceContentHashSchema,
});

/** One published core in the version picker. */
const coreSummarySchema = z.object({
  contentVersion: workshopEntryContentVersionSchema.optional(),
  coreVersion: cardCoreVersionSchema,
  cardManifestHash: sourceContentHashSchema,
  /** The schema version the manifest was published in; its bytes and hash never change. */
  publishedSchemaVersion: z.union(
    persistedCardManifestEnvelopeSchema.options.map((envelope) => envelope.shape.schemaVersion),
  ),
  source: sourceSchema,
  entryCount: countSchema,
  entryGroupCount: countSchema,
});

const sourceBindingSchema = z.object({
  sourceType: z.union(sourceBindingSchemaV1.options.map((binding) => binding.shape.sourceType)),
  sourceId: z.union([
    z.number().int().nonnegative(),
    z.string().min(1).max(128),
  ]),
  sourceName: z.string().min(1).max(512),
  contentHash: sourceContentHashSchema,
});

/** A built-in entry of the core, with its default switch and the base-card source it is bound to. */
const builtinEntrySchema = z.object({
  entryId: entryIdSchema,
  kind: entryKindSchema,
  defaultEnabled: z.boolean(),
  sourceBinding: sourceBindingSchema,
});

/**
 * An Entry Group: a named set of the core's entries to browse and switch together. It owns none of
 * them, and an entry may be a member of several groups.
 */
const entryGroupSchema = z.object({
  id: z.string().min(1).max(512),
  displayName: z.string().min(1).max(256),
  description: z.string().max(2_000),
  /** Member counts by kind, in kind order, for the kinds the group has. */
  memberCounts: z.array(z.object({
    kind: entryKindSchema,
    count: countSchema.positive(),
  })),
  members: z.array(builtinEntrySchema.pick({
    entryId: true,
    kind: true,
    defaultEnabled: true,
  })).min(1),
});

/**
 * The published cores, and the selected one as the single core: every built-in entry it owns, in
 * manifest order, then its Entry Groups.
 */
export const cardManifestAdministrationViewSchemaV2 = z.object({
  schemaVersion: z.literal(WorkshopCardManifestAdministrationSchemaVersion),
  items: z.array(coreSummarySchema).min(1),
  selected: coreSummarySchema.extend({
    validation: z.literal('loader-and-codec-valid'),
    coreId: z.literal(DAOYUAN_CORE_ID),
    entries: z.array(builtinEntrySchema),
    entryGroups: z.array(entryGroupSchema),
  }),
});

export type CardManifestAdministrationViewV2 = z.infer<
  typeof cardManifestAdministrationViewSchemaV2
>;
export type CardManifestAdministrationView = CardManifestAdministrationViewV2;

/**
 * A first-party page projection: it changes in place with the CardManifest page, and an open page
 * refreshes on a version mismatch (schema evolution §2.1).
 */
export const cardManifestAdministrationResponseCodec =
  createCurrentVersionedEnvelopeCodec({
    schemaVersion: WorkshopCardManifestAdministrationSchemaVersion,
    dataSchema: cardManifestAdministrationViewSchemaV2,
  });
