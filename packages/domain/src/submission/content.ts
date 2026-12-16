import {
  createEnvelopeSchema,
  createSingleVersionEnvelopeCodec,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import {
  workshopPackageNameOf,
  workshopPackageTypeOf,
  workshopPublisherIdOf,
} from '@daoyuan/content/workshop-identity';
import { openingPresetContentMapSchema } from '@daoyuan/domain/opening/contracts';

import {
  assetIdSchema,
  assetPathSchemaV1,
  blobIdSchema,
  displayLabelSchema,
  entryIdSchema,
  packageSummarySchema,
  packageTitleSchema,
  packageIdSchemaV1,
} from '@daoyuan/domain/mod-content/primitives';
import {
  assertNoLegacyInlineEntryContent,
  draftStylePathSchemaV1,
} from '@daoyuan/domain/mod-content/draft';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import {
  packageIdentitySchemaV1,
  packageTypeSchemaV1,
  packageVersionSchema,
  semverRangeSchema,
} from '@daoyuan/domain/mod-content/manifest';
import {
  workshopPatchedEntryContentSchema,
  type WorkshopEntryKind,
  addWorkshopReplacementOwnerIssues,
  atCurrentWorkshopEntryContentVersion,
  byWorkshopEntryContentVersion,
  byWorkshopEntryContentVersionAsCurrent,
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryOrderingShapeAt,
  workshopEntryUnion,
  type WorkshopEntryContentVersion,
  type WorkshopReleasedReplacementEntry,
} from '@daoyuan/domain/entry-content';
import {
  workshopPackageTagsSchema,
} from '@daoyuan/domain/dymod/package-tags';
import {
  isWorkshopEntryResourceReference,
  workshopAuthoringEntryUnion,
} from '@daoyuan/domain/entry-content/resource';

import {
  validationAssetSourceSchemaV1,
  type StoredValidationSnapshotData,
  type ValidationSnapshotDataV3,
} from './validation-snapshot';
import { workshopEntryIdentityPointers } from '@daoyuan/domain/entry-content/facts';
import { evaluateWorkshopEntryPatch, type WorkshopEntryPatchJson, type WorkshopEntryPatchOperation } from '@daoyuan/domain/entry-patch';
import { submissionEntry } from './kinds';
import { readLegacyEntryContentRecord } from './legacy-entry-content-storage';

// Review and Script Review resolve the same frozen submission baseline.
export type SubmissionOriginalRequest = Readonly<{
  submissionId: string;
  target: WorkshopReleasedReplacementEntry['target'];
}>;
export type SubmissionOriginal =
  | Readonly<{ status: 'available'; kind: WorkshopEntryKind; ownerVersion: string; content: unknown }>
  | Readonly<{ status: 'unavailable' }>;
export type SubmissionOriginalReader = (request: SubmissionOriginalRequest) => Promise<SubmissionOriginal>;

/** Both review paths evaluate the same frozen original, but report failures differently. */
export function evaluateSubmissionReplacement(
  entry: Readonly<{ type: WorkshopEntryKind; patch: readonly WorkshopEntryPatchOperation[] }>,
  original: Extract<SubmissionOriginal, { status: 'available' }>,
) {
  if (original.kind !== entry.type || !packageVersionSchema.safeParse(original.ownerVersion).success
    || !workshopPatchedEntryContentSchema(entry.type, 'published').safeParse(original.content).success) return null;
  const content = original.content as WorkshopEntryPatchJson;
  return {
    original: content,
    evaluation: evaluateWorkshopEntryPatch({
      original: content,
      patch: entry.patch,
      identityPointers: workshopEntryIdentityPointers(entry.type),
      contentSchema: workshopPatchedEntryContentSchema(entry.type, 'authored'),
    }),
  };
}

const SubmissionContentSchemaVersion = 4 as const;
const SubmissionReviewQueueSummarySchemaVersion = 1 as const;
export const MAX_SUBMISSION_REVIEW_QUEUE_SUMMARY_BYTES = 1_024;

/** Shipped SubmissionContent v1/v2 entries: entry-content 1, never scripts. */
const submissionEntrySchemaV1 = workshopEntryUnion(1, 'released');

/**
 * The shipped SubmissionContent envelope versions. Each keeps its
 * `data.assets` members in `submissionAssetSchemaV1`.
 */
const submissionContentSchemaVersionSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(SubmissionContentSchemaVersion),
]);

/** One frozen asset entry, the same in every shipped SubmissionContent version. */
const submissionAssetSchemaV1 = z.strictObject({
  label: displayLabelSchema,
  path: assetPathSchemaV1,
  blobId: blobIdSchema,
  source: validationAssetSourceSchemaV1,
});

/**
 * Decodes one `data.assets` member that a narrow reader selected by path,
 * beside its envelope's `schemaVersion`, without the rest of the
 * SubmissionContent. Only shipped envelope versions keep that layout (legacy
 * entry-content markers never touch `data.assets`), and the entry and its
 * source must name the same blob, as publication planning requires.
 */
export function decodeFrozenSubmissionAssetEntry(
  schemaVersion: unknown,
  entry: unknown,
):
  | Readonly<{ ok: true; asset: z.infer<typeof submissionAssetSchemaV1> }>
  | Readonly<{ ok: false; reason: 'absent' }>
  | Readonly<{ ok: false; reason: 'unknown_version' | 'invalid'; error?: z.ZodError }> {
  const version = submissionContentSchemaVersionSchema.safeParse(schemaVersion);
  if (!version.success) return Object.freeze({ ok: false, reason: 'unknown_version', error: version.error });
  if (entry === null || entry === undefined) return Object.freeze({ ok: false, reason: 'absent' });
  const asset = submissionAssetSchemaV1.safeParse(entry);
  if (!asset.success) return Object.freeze({ ok: false, reason: 'invalid', error: asset.error });
  if (asset.data.blobId !== asset.data.source.blobId) return Object.freeze({ ok: false, reason: 'invalid' });
  return Object.freeze({ ok: true, asset: asset.data });
}

export const submissionContentDataSchemaV1 = z.object({
  package: packageIdentitySchemaV1,
  summary: packageSummarySchema,
  tags: workshopPackageTagsSchema,
  dependencies: z.record(workshopNormalizedLabelSchema, semverRangeSchema).refine(
    (relations) => Object.keys(relations).length > 0,
    { message: 'A submission must declare at least one dependency' },
  ),
  conflicts: z.record(workshopNormalizedLabelSchema, semverRangeSchema),
  entries: z.record(entryIdSchema, submissionEntrySchemaV1).refine(
    (entries) => Object.keys(entries).length > 0,
    { message: 'A submission must contain at least one entry' },
  ),
  ordering: z.strictObject({
    ...workshopEntryOrderingShapeAt(1),
    styleOrder: z.array(draftStylePathSchemaV1),
  }),
  readme: normalizedTextSchema.nullable(),
  styles: z.record(draftStylePathSchemaV1, normalizedTextSchema),
  assets: z.record(assetIdSchema, submissionAssetSchemaV1),
});

export const submissionContentEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  submissionContentDataSchemaV1,
);

type SubmissionContentRefinementInput = Readonly<{
  dependencies: Readonly<Record<string, string>>;
  entries: Readonly<Record<string, unknown>>;
  openingPresets: Readonly<Record<string, unknown>>;
  ordering: Readonly<{ openingPresetOrder: readonly string[] }>;
}>;

function refineSubmissionRuntimeContent(content: SubmissionContentRefinementInput, context: z.RefinementCtx): void {
  const presets = Object.keys(content.openingPresets);
  if (Object.keys(content.entries).length + presets.length === 0) context.addIssue({ code: 'custom', path: ['openingPresets'], message: 'A submission must contain runtime content or an opening preset' });
  if (Object.keys(content.entries).length > 0 && Object.keys(content.dependencies).length === 0) context.addIssue({ code: 'custom', path: ['dependencies'], message: 'Runtime content must declare a dependency path' });
  const order = content.ordering.openingPresetOrder;
  if (order.length !== presets.length || new Set(order).size !== order.length || order.some((id) => !Object.hasOwn(content.openingPresets, id))) context.addIssue({ code: 'custom', path: ['ordering', 'openingPresetOrder'], message: 'Opening preset ordering must be an exact permutation' });
}

/**
 * A submitted replacement names an entry of another owner that the
 * submission depends on directly. Validation reports this to the author
 * first; the frozen content holds it as an invariant.
 */
function refineSubmissionReplacementOwners(
  content: Readonly<{
    package: Readonly<{ id: string }>;
    dependencies: Readonly<Record<string, string>>;
    entries: Readonly<Record<string, object>>;
  }>,
  context: z.RefinementCtx,
): void {
  addWorkshopReplacementOwnerIssues({
    packageId: content.package.id,
    dependencies: content.dependencies,
    entries: content.entries,
  }, context);
}

export const submissionContentDataSchemaV2 = submissionContentDataSchemaV1.extend({
  dependencies: z.record(workshopNormalizedLabelSchema, semverRangeSchema),
  entries: z.record(entryIdSchema, submissionEntrySchemaV1),
  openingPresets: openingPresetContentMapSchema,
  ordering: submissionContentDataSchemaV1.shape.ordering.extend({ openingPresetOrder: z.array(entryIdSchema) }),
}).superRefine(refineSubmissionRuntimeContent);
export const submissionContentEnvelopeSchemaV2 = createEnvelopeSchema(2, submissionContentDataSchemaV2);

/**
 * SubmissionContent v3 tags the entry-content version of its released entries
 * and entry orderings.
 */
function submissionContentDataSchemaAt<V extends WorkshopEntryContentVersion>(version: V) {
  return submissionContentDataSchemaV1.extend({
    dependencies: z.record(workshopNormalizedLabelSchema, semverRangeSchema),
    contentVersion: z.literal(version),
    entries: z.record(entryIdSchema, workshopEntryUnion(version, 'released')),
    openingPresets: openingPresetContentMapSchema,
    // Typed over every version, so the refinements accept each member.
    ordering: z.strictObject({
      ...workshopEntryOrderingShapeAt<WorkshopEntryContentVersion>(version),
      styleOrder: z.array(draftStylePathSchemaV1),
      openingPresetOrder: z.array(entryIdSchema),
    }),
  }).superRefine(refineSubmissionRuntimeContent).superRefine(refineSubmissionReplacementOwners);
}
export const submissionContentEnvelopeSchemaV3 = createEnvelopeSchema(
  3,
  byWorkshopEntryContentVersion(submissionContentDataSchemaAt),
);
/**
 * Materialized SubmissionContent: v3 content at the current entry-content
 * version, with every Regex/script body inline. Content consumers (rules,
 * compilation, Script Review) read this form; it is never stored.
 */
export const submissionContentDataSchema = submissionContentDataSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);

/** SubmissionContent v3 at any entry-content version, read as materialized content. */
export const submissionContentReaderSchemaV3 = createEnvelopeSchema(3, byWorkshopEntryContentVersionAsCurrent(
  submissionContentDataSchemaAt,
  submissionContentDataSchema,
  atCurrentWorkshopEntryContentVersion,
));

/**
 * SubmissionContent v4 keeps Regex/script entries as resource references
 * bound to the submission; every other field keeps its v3 meaning.
 */
function submissionContentDataSchemaV4At<V extends WorkshopEntryContentVersion>(version: V) {
  return submissionContentDataSchemaV1.extend({
    dependencies: z.record(workshopNormalizedLabelSchema, semverRangeSchema),
    contentVersion: z.literal(version),
    entries: z.record(entryIdSchema, workshopAuthoringEntryUnion(version, 'released')),
    openingPresets: openingPresetContentMapSchema,
    ordering: z.strictObject({
      ...workshopEntryOrderingShapeAt<WorkshopEntryContentVersion>(version),
      styleOrder: z.array(draftStylePathSchemaV1),
      openingPresetOrder: z.array(entryIdSchema),
    }),
  }).superRefine(refineSubmissionRuntimeContent).superRefine(refineSubmissionReplacementOwners);
}
export const submissionContentEnvelopeSchemaV4 = createEnvelopeSchema(
  4,
  byWorkshopEntryContentVersion(submissionContentDataSchemaV4At),
);
/** The stored current SubmissionContent: v4 at the current entry-content version. */
export const storedSubmissionContentDataSchema = submissionContentDataSchemaV4At(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);

/** SubmissionContent v4 at any entry-content version, read as the stored current content. */
export const submissionContentReaderSchemaV4 = createEnvelopeSchema(4, byWorkshopEntryContentVersionAsCurrent(
  submissionContentDataSchemaV4At,
  storedSubmissionContentDataSchema,
  atCurrentWorkshopEntryContentVersion,
));
export type SubmissionContentDataV1 = z.infer<typeof submissionContentDataSchemaV1>;
/** SubmissionContent v1 and v2 read as materialized content at the current entry-content version. */
function migrateSubmissionContentV1V2(
  persisted: Readonly<
    | { schemaVersion: 1; data: SubmissionContentDataV1 }
    | { schemaVersion: 2; data: SubmissionContentDataV2 }
  >,
): SubmissionContentData {
  const data: SubmissionContentDataV2 = persisted.schemaVersion === 2 ? persisted.data : {
    ...persisted.data,
    openingPresets: {},
    ordering: { ...persisted.data.ordering, openingPresetOrder: [] },
  };
  return atCurrentWorkshopEntryContentVersion(data);
}
/**
 * The shipped v1–v3 reader, which decodes to the materialized form. Only the
 * maintenance backfill and historical reconstruction use it.
 */
export const legacySubmissionContentCodecV3 = createVersionedEnvelopeCodec({
  schemaVersion: 3,
  dataSchema: submissionContentDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    submissionContentReaderSchemaV3,
    submissionContentEnvelopeSchemaV1,
    submissionContentEnvelopeSchemaV2,
  ]),
  migrate: migrateSubmissionContentV1V2,
});

/**
 * Reads v1–v4. Shipped content without Regex/script entries reads as current;
 * shipped inline Regex/script content fails closed, and its marked storage form
 * reads as references to the resources that hold the moved bodies.
 */
export const submissionContentCodec = createVersionedEnvelopeCodec({
  schemaVersion: SubmissionContentSchemaVersion,
  dataSchema: storedSubmissionContentDataSchema,
  persistedSchema: z.preprocess(
    (stored) => readLegacyEntryContentRecord('submission_content', stored),
    z.discriminatedUnion('schemaVersion', [
      submissionContentReaderSchemaV4,
      submissionContentReaderSchemaV3,
      submissionContentEnvelopeSchemaV1,
      submissionContentEnvelopeSchemaV2,
    ]),
  ),
  migrate: (persisted): StoredSubmissionContentData => {
    const legacy = persisted.schemaVersion === 3 ? persisted.data : migrateSubmissionContentV1V2(persisted);
    assertNoLegacyInlineEntryContent(legacy.entries, 'SubmissionContent');
    return legacy as unknown as StoredSubmissionContentData;
  },
});
export type SubmissionContentDataV2 = z.infer<typeof submissionContentDataSchemaV2>;
export type SubmissionContentData = z.infer<typeof submissionContentDataSchema>;
export type StoredSubmissionContentData = z.infer<typeof storedSubmissionContentDataSchema>;
/**
 * Bounded immutable projection used by review queue pages. Full submission
 * content remains the authority for detail reads and is intentionally absent
 * from this hot-path boundary.
 */
const submissionReviewQueueSummaryDataSchemaV1 = z.object({
  packageId: packageIdSchemaV1.refine(
    (packageId) => packageId.length <= 128,
    'Review queue package ID exceeds the storage boundary',
  ),
  packageType: packageTypeSchemaV1,
  version: packageVersionSchema.max(256),
  displayName: packageTitleSchema,
}).superRefine(({ packageId, packageType }, context) => {
  if (workshopPackageTypeOf(packageId) !== packageType) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Review queue package type must match the package ID namespace',
    });
  }
});

export const submissionReviewQueueSummaryCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: SubmissionReviewQueueSummarySchemaVersion,
  dataSchema: submissionReviewQueueSummaryDataSchemaV1,
});

type SubmissionProjectionSource = Pick<
  ValidationSnapshotDataV3,
  'packageId' | 'packageType' | 'draft' | 'assetSources'
>;
type StoredSubmissionProjectionSource = Pick<
  StoredValidationSnapshotData,
  'packageId' | 'packageType' | 'draft' | 'assetSources'
>;

function packageIdentity(source: SubmissionProjectionSource | StoredSubmissionProjectionSource): unknown {
  const { draft } = source;
  if (source.packageType === 'dlc') {
    return {
      type: 'dlc',
      id: source.packageId,
      name: workshopPackageNameOf(source.packageId),
      version: draft.data.version,
      displayName: draft.data.displayName,
    };
  }
  return {
    type: 'mod',
    id: source.packageId,
    name: workshopPackageNameOf(source.packageId),
    version: draft.data.version,
    displayName: draft.data.displayName,
    publisherId: workshopPublisherIdOf(source.packageId),
  };
}

export type SubmissionProjectionIssue = Readonly<{
  path: readonly PropertyKey[];
  message: string;
}>;

// The runner owns and deep-freezes its materialized snapshot before rules; reuse that identity.
// Mutable direct callers receive a fresh projection on every call.
const frozenValidationSnapshotProjections = new WeakMap<object, SubmissionContentProjection>();

function freezeCachedProjection(value: unknown): void {
  if (value === null || typeof value !== 'object') return;
  Object.values(value).forEach(freezeCachedProjection);
  Object.freeze(value);
}

type SubmissionContentProjection =
  | Readonly<{ success: true; data: SubmissionContentData }>
  | Readonly<{ success: false; issues: readonly SubmissionProjectionIssue[] }>;

function submissionContentCandidate(
  source: SubmissionProjectionSource | StoredSubmissionProjectionSource,
) {
  const { data: draft } = source.draft;
  // The owning output schema clones these borrowed fields during parsing.
  return {
    package: packageIdentity(source),
    summary: draft.summary,
    tags: draft.tags,
    dependencies: draft.dependencies,
    conflicts: draft.conflicts,
    openingPresets: draft.openingPresets,
    entries: Object.fromEntries(Object.entries(draft.entries).map(([entryId, entry]) => (
      [entryId, isWorkshopEntryResourceReference(entry) ? entry : submissionEntry(entry)]
    ))),
    contentVersion: draft.contentVersion,
    ordering: draft.ordering,
    readme: draft.readme,
    styles: draft.styles,
    assets: Object.fromEntries(Object.entries(draft.assets).map(([assetId, asset]) => (
      [assetId, {
        label: asset.label,
        path: asset.path,
        blobId: asset.blobId,
        source: source.assetSources[assetId],
      }]
    ))),
  };
}

export function projectAuthoringDraftToSubmissionContent(
  source: SubmissionProjectionSource,
): SubmissionContentProjection {
  const { data: draft } = source.draft;
  const parsed = submissionContentDataSchema.safeParse(submissionContentCandidate(source));
  if (parsed.success) {
    return Object.freeze({ success: true, data: parsed.data });
  }
  const issues: SubmissionProjectionIssue[] = parsed.error.issues.map((issue) => Object.freeze({
    path: [...issue.path], message: issue.message,
  }));
  // Object-level Zod refinements do not run after an invalid entry member.
  // Preserve the independently knowable dependency error in the all-findings projection.
  if (Object.keys(draft.entries).length > 0 && Object.keys(draft.dependencies).length === 0
    && !issues.some((issue) => issue.path[0] === 'dependencies')) {
    issues.push({ path: ['dependencies'], message: 'Runtime content must declare a dependency path' });
  }
  return Object.freeze({ success: false, issues: Object.freeze(issues) });
}

/**
 * Purely normalizes the authoring-friendly Draft into the strict immutable
 * submission shape. It never mutates the snapshot and reports every invalid
 * field so the ruleset can attach stable locators instead of failing fast.
 */
export function projectValidationSnapshotToSubmissionContent(
  snapshot: ValidationSnapshotDataV3,
): SubmissionContentProjection {
  const reusable = Object.isFrozen(snapshot);
  const cached = reusable ? frozenValidationSnapshotProjections.get(snapshot) : undefined;
  if (cached) return cached;

  const projection = projectAuthoringDraftToSubmissionContent(snapshot);
  if (!reusable) return projection;

  freezeCachedProjection(projection);
  frozenValidationSnapshotProjections.set(snapshot, projection);
  return projection;
}

/**
 * Projects a stored snapshot into stored SubmissionContent without reading
 * any resource: Regex/script entries stay references bound to the same
 * objects. Validation proves the materialized content first; this projection
 * only writes and re-verifies the stored candidate.
 */
export function projectStoredValidationSnapshotToSubmissionContent(
  snapshot: StoredValidationSnapshotData,
):
  | Readonly<{ success: true; data: StoredSubmissionContentData }>
  | Readonly<{ success: false; issues: readonly SubmissionProjectionIssue[] }> {
  const parsed = storedSubmissionContentDataSchema.safeParse(submissionContentCandidate(snapshot));
  return parsed.success
    ? Object.freeze({ success: true, data: parsed.data })
    : Object.freeze({
      success: false,
      issues: Object.freeze(parsed.error.issues.map((issue) => Object.freeze({
        path: [...issue.path], message: issue.message,
      }))),
    });
}
