import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';
import { openingPresetContentMapSchema } from '@daoyuan/domain/opening/contracts';

import {
  addExactPermutationIssues,
  addWorkshopEntryOrderingIssues,
  atCurrentWorkshopEntryContentVersion,
  byWorkshopEntryContentVersion,
  byWorkshopEntryContentVersionAsCurrent,
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryOrderingShapeAt,
  workshopPackageOrderingSchemaAt,
  workshopEntryPatchAssetIds,
  replacementImagePatch,
  workshopEntryUnion,
  type WorkshopEntryUnion,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import {
  isWorkshopEntityEntry,
  isWorkshopReplacementEntry,
  workshopEntryLocalId,
  workshopEntryOrderGroup,
} from '@daoyuan/domain/entry-content/facts';
import {
  isWorkshopEntryResourceKind,
  isWorkshopEntryResourceReference,
  workshopAuthoringEntryUnion,
  type StoredResourceReference,
} from '@daoyuan/domain/entry-content/resource';
import {
  assetIdSchema,
  assetPathSchemaV1,
  blobIdSchema,
  displayTextSchema,
  entryIdSchema,
  packageSummaryInputSchema,
  packageTitleInputSchema,
  stylePathSchemaV1,
} from './primitives';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import { workshopPackageTagsSchema } from '@daoyuan/domain/dymod/package-tags';

export const AuthoringDraftSchemaVersion = 4 as const;

/** Shipped Draft v1/v2 entries: entry-content version 1, never scripts. */
export const draftEntrySchemaV1 = workshopEntryUnion(1, 'draft');

const inheritedReleaseAssetSourceSchemaV1 = z.strictObject({
  kind: z.literal('inherited_release'),
  releaseId: z.uuidv7(),
  assetId: assetIdSchema,
  blobId: blobIdSchema,
});

const draftPrivateAssetSourceSchemaV1 = z.strictObject({
  kind: z.literal('draft_private'),
  privateObjectId: z.uuidv7(),
  blobId: blobIdSchema,
});

const draftAssetSourceSchemaV1 = z.discriminatedUnion('kind', [
  inheritedReleaseAssetSourceSchemaV1,
  draftPrivateAssetSourceSchemaV1,
]);

const draftAssetSchemaV1 = z.strictObject({
  label: displayTextSchema,
  path: assetPathSchemaV1,
  blobId: blobIdSchema,
  source: draftAssetSourceSchemaV1,
});


function addUniqueIdentityIssue<Value extends string | number>(
  seen: Set<Value>,
  value: Value,
  path: readonly (string | number)[],
  message: string,
  context: z.RefinementCtx,
): void {
  if (seen.has(value)) {
    context.addIssue({ code: 'custom', path: [...path], message });
  }
  seen.add(value);
}

const authoringDraftAssetsSchemaV1 = z.record(assetIdSchema, draftAssetSchemaV1).superRefine((assets, context) => {
  const assetPaths = new Set<string>();
  for (const [assetId, asset] of Object.entries(assets)) {
    if (assetPaths.has(asset.path)) {
      context.addIssue({ code: 'custom', path: [assetId, 'path'], message: 'Asset virtual paths must be unique within a Draft' });
    }
    assetPaths.add(asset.path);
    if (asset.source.blobId !== asset.blobId) {
      context.addIssue({ code: 'custom', path: [assetId, 'source', 'blobId'], message: 'Asset source blobId must match the current asset blobId' });
    }
    if (asset.source.kind === 'inherited_release' && asset.source.assetId !== assetId) {
      context.addIssue({ code: 'custom', path: [assetId, 'source', 'assetId'], message: 'Inherited source assetId must match its draft asset key' });
    }
  }
});

/**
 * The entries of every Draft version, as the refinements read them. An entry
 * of a version without operations is an addition and states none, so only the
 * replacement is told apart by its operation.
 */
type AuthoringDraftRefinementEntry =
  | z.output<WorkshopEntryUnion<WorkshopEntryContentVersion, 'draft'>>
  | StoredResourceReference;

type AuthoringDraftContentRefinementInput = Readonly<{
  assets: Readonly<Record<string, DraftAssetV1>>;
  entries: Readonly<Record<string, AuthoringDraftRefinementEntry>>;
  ordering: Readonly<{ styleOrder: readonly string[] } & Partial<Record<string, readonly string[]>>>;
  styles: Readonly<Record<string, string>>;
}>;

/**
 * Shared Draft content invariants over one entry-content version: Draft v1/v2
 * use version 1, which has no script entries or script ordering.
 */
function refineAuthoringDraftContent(version: WorkshopEntryContentVersion) {
  return (
    { assets, entries, ordering, styles }: AuthoringDraftContentRefinementInput,
    context: z.RefinementCtx,
  ): void => {
    addWorkshopEntryOrderingIssues(version, entries, ordering, context);
    addExactPermutationIssues(
      ordering.styleOrder,
      Object.keys(styles),
      ['ordering', 'styleOrder'],
      context,
    );

    const localIds = new Map<string, Set<number | string>>();
    for (const [entryId, entry] of Object.entries(entries)) {
      // A replacement owns no local ID: its target keeps its own. The images
      // its patch adds are the declaring Draft's assets, like any entry's.
      if (isWorkshopReplacementEntry(entry)) {
        if (isWorkshopEntryResourceReference(entry)) continue;
        const patch = replacementImagePatch(entry.type, entry);
        if (!patch) continue;
        workshopEntryPatchAssetIds(patch).forEach((assetId) => {
          if (!(assetId in assets)) {
            context.addIssue({
              code: 'custom',
              path: ['entries', entryId, 'patch'],
              message: 'Entry image references must resolve in the current Draft',
            });
          }
        });
        continue;
      }
      const localId = workshopEntryLocalId(entry);
      if (localId !== null) {
        const scope = workshopEntryOrderGroup(entry.type);
        const seen = localIds.get(scope) ?? new Set<number | string>();
        localIds.set(scope, seen);
        addUniqueIdentityIssue(
          seen,
          localId,
          isWorkshopEntityEntry(entry)
            ? ['entries', entryId, 'content', 'worldbook', 'id']
            : isWorkshopEntryResourceReference(entry)
              ? ['entries', entryId, 'localId']
              : ['entries', entryId, 'content', 'id'],
          isWorkshopEntityEntry(entry)
            ? 'Worldbook numeric IDs must be unique within a Draft'
            : 'Regex IDs must be unique within a Draft',
          context,
        );
      }
      if (!isWorkshopEntityEntry(entry)) continue;
      entry.content.images.forEach(({ assetId }, index) => {
        if (assetId !== null && !(assetId in assets)) {
          context.addIssue({
            code: 'custom',
            path: ['entries', entryId, 'content', 'images', index, 'assetId'],
            message: 'Entry image references must resolve in the current Draft',
          });
        }
      });
    }
  };
}

const authoringDraftDataShapeV1 = {
  version: normalizedTextSchema,
  displayName: packageTitleInputSchema,
  summary: packageSummaryInputSchema,
  tags: workshopPackageTagsSchema,
  dependencies: z.record(workshopNormalizedLabelSchema, normalizedTextSchema),
  conflicts: z.record(workshopNormalizedLabelSchema, normalizedTextSchema),
  entries: z.record(entryIdSchema, draftEntrySchemaV1),
  ordering: z.strictObject({
    ...workshopEntryOrderingShapeAt(1),
    styleOrder: z.array(stylePathSchemaV1),
  }),
  readme: normalizedTextSchema.nullable(),
  styles: z.record(stylePathSchemaV1, normalizedTextSchema),
  assets: authoringDraftAssetsSchemaV1,
} as const;

export const authoringDraftDataSchemaV1 = z.object(authoringDraftDataShapeV1)
  .superRefine(refineAuthoringDraftContent(1));

export const authoringDraftEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  authoringDraftDataSchemaV1,
);

export const authoringDraftDataSchemaV2 = authoringDraftDataSchemaV1.safeExtend({
  openingPresets: openingPresetContentMapSchema,
  ordering: authoringDraftDataSchemaV1.shape.ordering.extend({
    openingPresetOrder: z.array(entryIdSchema),
  }),
}).superRefine((draft, context) => refineOpeningPresetOrdering(draft, context));

export const authoringDraftEnvelopeSchemaV2 = createEnvelopeSchema(2, authoringDraftDataSchemaV2);

function refineOpeningPresetOrdering(
  draft: Readonly<{
    openingPresets: Readonly<Record<string, unknown>>;
    ordering: Readonly<{ openingPresetOrder: readonly string[] }>;
  }>,
  context: z.RefinementCtx,
): void {
  addExactPermutationIssues(draft.ordering.openingPresetOrder,
    Object.keys(draft.openingPresets), ['ordering', 'openingPresetOrder'], context);
}

/** The members v3 and v4 share; only their entries differ. */
function taggedAuthoringDraftShapeAt<V extends WorkshopEntryContentVersion>(version: V) {
  return {
    ...authoringDraftDataShapeV1,
    contentVersion: z.literal(version),
    openingPresets: openingPresetContentMapSchema,
    ordering: workshopPackageOrderingSchemaAt(version),
  };
}

/**
 * Draft v3 tags the entry-content version of its entries and entry orderings
 * (`contentVersion`), so a new entry kind changes entry content, not the Draft.
 */
function authoringDraftDataSchemaAt<V extends WorkshopEntryContentVersion>(version: V) {
  return z.object({
    ...taggedAuthoringDraftShapeAt(version),
    entries: z.record(entryIdSchema, workshopEntryUnion(version, 'draft')),
  }).superRefine(refineAuthoringDraftContent(version)).superRefine(refineOpeningPresetOrdering);
}

export const authoringDraftEnvelopeSchemaV3 = createEnvelopeSchema(
  3,
  byWorkshopEntryContentVersion(authoringDraftDataSchemaAt),
);

/**
 * A materialized Draft: Draft v3 content at the current entry-content version,
 * with every Regex/script entry's native body inline. Content consumers
 * (validation rules, preview, compilation) work on this form; it is never the
 * stored current form.
 */
export const materializedAuthoringDraftDataSchema = authoringDraftDataSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);

/** Draft v3 at any entry-content version, read as the materialized Draft. */
export const authoringDraftReaderSchemaV3 = createEnvelopeSchema(3, byWorkshopEntryContentVersionAsCurrent(
  authoringDraftDataSchemaAt,
  materializedAuthoringDraftDataSchema,
  atCurrentWorkshopEntryContentVersion,
));

/**
 * Draft v4 keeps Regex/script entries as resource references; their content
 * lives in immutable private resources. Worldbook/Character entries and every
 * other field keep their v3 meaning.
 */
function authoringDraftDataSchemaV4At<V extends WorkshopEntryContentVersion>(version: V) {
  return z.object({
    ...taggedAuthoringDraftShapeAt(version),
    entries: z.record(entryIdSchema, workshopAuthoringEntryUnion(version, 'draft')),
  }).superRefine(refineAuthoringDraftContent(version)).superRefine(refineOpeningPresetOrdering);
}

/** The current Draft: Draft v4 at the current entry-content version. */
export const authoringDraftDataSchema = authoringDraftDataSchemaV4At(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);

/** Draft v4 at any entry-content version, read as the current Draft. */
export const authoringDraftReaderSchemaV4 = createEnvelopeSchema(4, byWorkshopEntryContentVersionAsCurrent(
  authoringDraftDataSchemaV4At,
  authoringDraftDataSchema,
  atCurrentWorkshopEntryContentVersion,
));
/** The basic information of a Draft: what its slice stores and its author saves. */
export const authoringDraftBasicSliceValueSchemaV1 = z.strictObject({
  version: authoringDraftDataSchema.shape.version,
  displayName: authoringDraftDataSchema.shape.displayName,
  summary: authoringDraftDataSchema.shape.summary,
  tags: authoringDraftDataSchema.shape.tags,
});
export type AuthoringDraftBasicValue = z.infer<typeof authoringDraftBasicSliceValueSchemaV1>;
/** The relations of a Draft: what its slice stores and its author saves. */
export const authoringDraftRelationsSliceValueSchemaV1 = z.strictObject({
  dependencies: authoringDraftDataSchema.shape.dependencies,
  conflicts: authoringDraftDataSchema.shape.conflicts,
});
export type AuthoringDraftRelationsValue = z.infer<typeof authoringDraftRelationsSliceValueSchemaV1>;
export const authoringDraftOpeningPresetsSliceValueSchemaV2 = z.object({
  openingPresets: authoringDraftDataSchemaV2.shape.openingPresets,
  openingPresetOrder: authoringDraftDataSchemaV2.shape.ordering.shape.openingPresetOrder,
}).superRefine((value, context) => {
  addExactPermutationIssues(value.openingPresetOrder, Object.keys(value.openingPresets), ['openingPresetOrder'], context);
});
/** Draft v1 and v2 read as the materialized Draft at the current entry-content version. */
function migrateAuthoringDraftV1V2(
  persisted: Readonly<{ schemaVersion: 1; data: AuthoringDraftDataV1 } | { schemaVersion: 2; data: AuthoringDraftDataV2 }>,
): MaterializedAuthoringDraftData {
  const data: AuthoringDraftDataV2 = persisted.schemaVersion === 2 ? persisted.data : {
    ...persisted.data,
    openingPresets: {},
    ordering: { ...persisted.data.ordering, openingPresetOrder: [] },
  };
  return atCurrentWorkshopEntryContentVersion(data);
}

/**
 * The shipped v1–v3 reader, which decodes to the materialized form. Only the
 * maintenance backfill and historical reconstruction use it; current readers
 * use `authoringDraftCodec`.
 */
export const legacyAuthoringDraftCodecV3 = createVersionedEnvelopeCodec({
  schemaVersion: 3,
  dataSchema: materializedAuthoringDraftDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    authoringDraftReaderSchemaV3,
    authoringDraftEnvelopeSchemaV1,
    authoringDraftEnvelopeSchemaV2,
  ]),
  migrate: migrateAuthoringDraftV1V2,
});

/**
 * A shipped Draft that still holds a Regex/script body inline. Current
 * readers fail closed: the maintenance backfill moves those bodies to
 * resources before current writers run.
 */
export class LegacyInlineEntryContentError extends Error {
  override readonly name = 'LegacyInlineEntryContentError';
}

/** Rejects inline Regex/script entries of a shipped carrier. */
export function assertNoLegacyInlineEntryContent(
  entries: Readonly<Record<string, Readonly<{ type: string }>>>,
  carrier: string,
): void {
  for (const [entryId, entry] of Object.entries(entries)) {
    if (isWorkshopEntryResourceKind(entry.type) && !isWorkshopEntryResourceReference(entry)) {
      throw new LegacyInlineEntryContentError(
        `${carrier} entry ${entryId} keeps inline ${entry.type} content; it must be migrated to a resource`,
      );
    }
  }
}

/**
 * A shipped Draft without Regex/script entries is a valid current Draft: its
 * remaining entries keep their meaning. One with them fails closed.
 */
function migrateLegacyAuthoringDraft(data: MaterializedAuthoringDraftData): AuthoringDraftData {
  assertNoLegacyInlineEntryContent(data.entries, 'Authoring Draft');
  return data as unknown as AuthoringDraftData;
}

export const authoringDraftCodec = createVersionedEnvelopeCodec({
  schemaVersion: AuthoringDraftSchemaVersion,
  dataSchema: authoringDraftDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    authoringDraftReaderSchemaV4,
    authoringDraftReaderSchemaV3,
    authoringDraftEnvelopeSchemaV1,
    authoringDraftEnvelopeSchemaV2,
  ]),
  migrate: (persisted) => migrateLegacyAuthoringDraft(
    persisted.schemaVersion === 3 ? persisted.data : migrateAuthoringDraftV1V2(persisted),
  ),
});
export type AuthoringDraftDataV2 = z.infer<typeof authoringDraftDataSchemaV2>;
export type AuthoringDraftData = z.infer<typeof authoringDraftDataSchema>;
export type MaterializedAuthoringDraftData = z.infer<typeof materializedAuthoringDraftDataSchema>;
export type AuthoringDraftEntry = AuthoringDraftData['entries'][string];

type DraftResourceBinding = Readonly<Pick<StoredResourceReference, 'type' | 'source'>>;

/** Every resource binding of a Draft or submission, by entry. */
export function collectDraftEntryContentSources(
  draft: Readonly<{
    entries: Readonly<Record<string, DraftResourceBinding | { type: AuthoringDraftEntry['type']; source?: never }>>;
  }>,
): ReadonlyMap<string, DraftResourceBinding> {
  const sources = new Map<string, DraftResourceBinding>();
  for (const [entryId, entry] of Object.entries(draft.entries)) {
    if (isWorkshopEntryResourceReference(entry)) sources.set(entryId, { type: entry.type, source: entry.source });
  }
  return sources;
}

export type DraftEntryV1 = z.infer<typeof draftEntrySchemaV1>;
export type DraftAssetSourceV1 = z.infer<typeof draftAssetSourceSchemaV1>;
export type DraftAssetV1 = z.infer<typeof draftAssetSchemaV1>;
type AuthoringDraftDataV1 = z.infer<typeof authoringDraftDataSchemaV1>;

export type ReadonlyAuthoringDraftData = Readonly<AuthoringDraftData>;
