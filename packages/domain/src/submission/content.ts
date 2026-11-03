import {
  createEnvelopeSchema,
  createSingleVersionEnvelopeCodec,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { openingPresetContentMapSchema } from '@daoyuan/domain/opening/contracts';

import {
  assetIdSchema,
  assetPathSchemaV1,
  assertNoLegacyInlineEntryContent,
  authoringDraftEnvelopeSchemaV1,
  legacyAuthoringDraftCodecV3,
  blobIdSchema,
  draftStylePathSchemaV1,
  displayLabelSchema,
  entryIdSchema,
  labelSchema,
  normalizedTextSchema,
  packageIdSchemaV1,
  packageIdentitySchemaV1,
  packageSummarySchema,
  packageTitleSchema,
  packageNameFromId,
  packageTypeSchemaV1,
  packageVersionSchema,
  publisherIdFromModPackageId,
  semverRangeSchema,
} from '@daoyuan/domain/mod-content';
import {
  byWorkshopEntryContentVersion,
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  normalizeWorkshopEntryOrdering,
  workshopEntryOrderingShapeAt,
  workshopEntryUnion,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import {
  workshopPackageTagsSchema,
} from '@daoyuan/domain/dymod/package-tags';
import {
  isWorkshopEntryResourceReference,
  workshopAuthoringEntryUnion,
  type WorkshopEntryResourceReference,
} from '@daoyuan/domain/entry-content/resource';

import {
  validationAssetSourceSchemaV1,
  type StoredValidationSnapshotData,
  type ValidationSnapshotDataV3,
} from './validation-snapshot';
import { submissionReleasedEntry } from './kinds';
import { readLegacyEntryContentRecord } from './legacy-entry-content-storage';

const SubmissionContentSchemaVersion = 4 as const;
const SubmissionReviewQueueSummarySchemaVersion = 1 as const;
export const MAX_SUBMISSION_REVIEW_QUEUE_SUMMARY_BYTES = 1_024;

/** Shipped SubmissionContent v1/v2 entries: entry-content 1, never scripts. */
const submissionEntrySchemaV1 = workshopEntryUnion(1, 'released');

const submissionAssetSchemaV1 = z.strictObject({
  label: displayLabelSchema,
  path: assetPathSchemaV1,
  blobId: blobIdSchema,
  source: validationAssetSourceSchemaV1,
});

/**
 * Minimal immutable source shared by validation snapshots and PackageRelease
 * authoring snapshots. Keeping this projection boundary versioned prevents
 * release diff reconstruction from copying normalization rules.
 */
const submissionProjectionSourceBaseSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  packageType: z.enum(['dlc', 'mod']),
  baseReleaseId: z.uuidv7().nullable(),
  draft: authoringDraftEnvelopeSchemaV1,
  assetSources: z.record(assetIdSchema, validationAssetSourceSchemaV1),
});
const submissionProjectionSourceBaseSchemaV2 = z.strictObject({ ...submissionProjectionSourceBaseSchemaV1.shape, draft: legacyAuthoringDraftCodecV3.decodedSchema });
function refineSubmissionProjectionSource(source: z.infer<typeof submissionProjectionSourceBaseSchemaV1> | z.infer<typeof submissionProjectionSourceBaseSchemaV2>, context: z.RefinementCtx): void {
  if (!source.packageId.startsWith(`${source.packageType}:`)) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Package type must match the package ID namespace',
    });
  }

  const draftAssetIds = Object.keys(source.draft.data.assets);
  const sourceAssetIds = Object.keys(source.assetSources);
  const draftAssetIdSet = new Set(draftAssetIds);
  if (
    draftAssetIds.length !== sourceAssetIds.length
    || sourceAssetIds.some((assetId) => !draftAssetIdSet.has(assetId))
  ) {
    context.addIssue({
      code: 'custom',
      path: ['assetSources'],
      message: 'Asset sources must exactly cover the authoring Draft',
    });
  }

  for (const [assetId, asset] of Object.entries(source.draft.data.assets)) {
    const frozen = source.assetSources[assetId];
    if (!frozen) continue;
    if (frozen.blobId !== asset.blobId || frozen.kind !== asset.source.kind) {
      context.addIssue({
        code: 'custom',
        path: ['assetSources', assetId],
        message: 'Asset source must match the authoring Draft binding',
      });
    }
    if (
      frozen.kind === 'draft_private'
      && asset.source.kind === 'draft_private'
      && frozen.privateObjectId !== asset.source.privateObjectId
    ) {
      context.addIssue({
        code: 'custom',
        path: ['assetSources', assetId, 'privateObjectId'],
        message: 'Private asset identity must match the authoring Draft binding',
      });
    }
    if (
      frozen.kind === 'inherited_release'
      && asset.source.kind === 'inherited_release'
      && (
        frozen.releaseId !== asset.source.releaseId
        || frozen.assetId !== asset.source.assetId
        || frozen.assetId !== assetId
        || source.baseReleaseId !== frozen.releaseId
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['assetSources', assetId],
        message: 'Inherited asset identity must match the authoring release binding',
      });
    }
  }
}
const submissionProjectionSourceSchemaV2 = submissionProjectionSourceBaseSchemaV2.superRefine(refineSubmissionProjectionSource);

export const submissionContentDataSchemaV1 = z.object({
  package: packageIdentitySchemaV1,
  summary: packageSummarySchema,
  tags: workshopPackageTagsSchema,
  dependencies: z.record(labelSchema, semverRangeSchema).refine(
    (relations) => Object.keys(relations).length > 0,
    { message: 'A submission must declare at least one dependency' },
  ),
  conflicts: z.record(labelSchema, semverRangeSchema),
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

export const submissionContentDataSchemaV2 = submissionContentDataSchemaV1.extend({
  dependencies: z.record(labelSchema, semverRangeSchema),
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
    dependencies: z.record(labelSchema, semverRangeSchema),
    contentVersion: z.literal(version),
    entries: z.record(entryIdSchema, workshopEntryUnion(version, 'released')),
    openingPresets: openingPresetContentMapSchema,
    // Typed over every version, so the refinements accept each member.
    ordering: z.strictObject({
      ...workshopEntryOrderingShapeAt<WorkshopEntryContentVersion>(version),
      styleOrder: z.array(draftStylePathSchemaV1),
      openingPresetOrder: z.array(entryIdSchema),
    }),
  }).superRefine(refineSubmissionRuntimeContent);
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

/**
 * SubmissionContent v4 keeps Regex/script entries as resource references
 * bound to the submission; every other field keeps its v3 meaning.
 */
function submissionContentDataSchemaV4At<V extends WorkshopEntryContentVersion>(version: V) {
  return submissionContentDataSchemaV1.extend({
    dependencies: z.record(labelSchema, semverRangeSchema),
    contentVersion: z.literal(version),
    entries: z.record(entryIdSchema, workshopAuthoringEntryUnion(version, 'released')),
    openingPresets: openingPresetContentMapSchema,
    ordering: z.strictObject({
      ...workshopEntryOrderingShapeAt<WorkshopEntryContentVersion>(version),
      styleOrder: z.array(draftStylePathSchemaV1),
      openingPresetOrder: z.array(entryIdSchema),
    }),
  }).superRefine(refineSubmissionRuntimeContent);
}
export const submissionContentEnvelopeSchemaV4 = createEnvelopeSchema(
  4,
  byWorkshopEntryContentVersion(submissionContentDataSchemaV4At),
);
/** The stored current SubmissionContent: v4 at the current entry-content version. */
export const storedSubmissionContentDataSchema = submissionContentDataSchemaV4At(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);
export type SubmissionContentDataV1 = z.infer<typeof submissionContentDataSchemaV1>;
function migrateSubmissionContentV1(data: SubmissionContentDataV1): SubmissionContentDataV2 {
  return { ...data, openingPresets: {}, ordering: { ...data.ordering, openingPresetOrder: [] } };
}
/** SubmissionContent v2 and every v3 tag read as the current entry-content version. */
function migrateSubmissionEntryContent(
  data: SubmissionContentDataV2 | z.infer<typeof submissionContentEnvelopeSchemaV3>['data'],
): SubmissionContentData {
  return {
    ...data,
    contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
    ordering: normalizeWorkshopEntryOrdering(data.ordering),
  };
}
/**
 * The shipped v1–v3 reader, which decodes to the materialized form. Only the
 * maintenance backfill and historical reconstruction use it.
 */
export const legacySubmissionContentCodecV3 = createVersionedEnvelopeCodec({
  schemaVersion: 3,
  dataSchema: submissionContentDataSchema,
  persistedSchema: z.union([
    submissionContentEnvelopeSchemaV1,
    submissionContentEnvelopeSchemaV2,
    submissionContentEnvelopeSchemaV3,
  ]),
  migrate: (persisted) => migrateSubmissionEntryContent(persisted.schemaVersion === 1
    ? migrateSubmissionContentV1(persisted.data)
    : persisted.data),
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
    z.union([
      submissionContentEnvelopeSchemaV1,
      submissionContentEnvelopeSchemaV2,
      submissionContentEnvelopeSchemaV3,
      submissionContentEnvelopeSchemaV4,
    ]),
  ),
  migrate: (persisted): StoredSubmissionContentData => {
    if (persisted.schemaVersion === 4) {
      return {
        ...persisted.data,
        contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
        ordering: normalizeWorkshopEntryOrdering(persisted.data.ordering),
      } as StoredSubmissionContentData;
    }
    const legacy = migrateSubmissionEntryContent(persisted.schemaVersion === 1
      ? migrateSubmissionContentV1(persisted.data)
      : persisted.data);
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
  if (!packageId.startsWith(`${packageType}:`)) {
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

type SubmissionProjectionSourceV1 = z.infer<typeof submissionProjectionSourceSchemaV2>;

function packageIdentity(source: SubmissionProjectionSourceV1): unknown {
  const { draft } = source;
  if (source.packageType === 'dlc') {
    return {
      type: 'dlc',
      id: source.packageId,
      name: packageNameFromId(source.packageId),
      version: draft.data.version,
      displayName: draft.data.displayName,
    };
  }
  return {
    type: 'mod',
    id: source.packageId,
    name: packageNameFromId(source.packageId),
    version: draft.data.version,
    displayName: draft.data.displayName,
    publisherId: publisherIdFromModPackageId(source.packageId),
  };
}

export type SubmissionProjectionIssue = Readonly<{
  path: readonly PropertyKey[];
  message: string;
}>;

type SubmissionContentProjection =
  | Readonly<{ success: true; data: SubmissionContentData }>
  | Readonly<{ success: false; issues: readonly SubmissionProjectionIssue[] }>;

export function projectAuthoringDraftToSubmissionContent(
  rawSource: z.input<typeof submissionProjectionSourceSchemaV2>,
): SubmissionContentProjection {
  const parsedSource = submissionProjectionSourceSchemaV2.safeParse(rawSource);
  if (!parsedSource.success) {
    return Object.freeze({
      success: false,
      issues: parsedSource.error.issues.map((issue) => Object.freeze({
        path: [...issue.path],
        message: issue.message,
      })),
    });
  }
  const source = parsedSource.data;
  const { data: draft } = source.draft;
  const candidate = {
    package: packageIdentity(source),
    summary: draft.summary,
    tags: [...draft.tags],
    dependencies: { ...draft.dependencies },
    conflicts: { ...draft.conflicts },
    openingPresets: draft.openingPresets,
    entries: Object.fromEntries(Object.entries(draft.entries).map(([entryId, entry]) => (
      [entryId, submissionReleasedEntry(entry)]
    ))),
    contentVersion: draft.contentVersion,
    ordering: Object.fromEntries(Object.entries(draft.ordering).map(([key, order]) => [key, [...order]])),
    readme: draft.readme,
    styles: { ...draft.styles },
    assets: Object.fromEntries(Object.entries(draft.assets).map(([assetId, asset]) => (
      [assetId, {
        label: asset.label,
        path: asset.path,
        blobId: asset.blobId,
        source: source.assetSources[assetId],
      }]
    ))),
  };
  const parsed = submissionContentDataSchema.safeParse(candidate);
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
  return projectAuthoringDraftToSubmissionContent({
    packageId: snapshot.packageId,
    packageType: snapshot.packageType,
    baseReleaseId: snapshot.baseRelease?.releaseId ?? null,
    draft: snapshot.draft,
    assetSources: snapshot.assetSources,
  });
}


type StoredProjectionDraft = StoredValidationSnapshotData['draft']['data'];

function storedReleasedEntry(entry: StoredProjectionDraft['entries'][string]): unknown {
  if (!isWorkshopEntryResourceReference(entry)) {
    return submissionReleasedEntry(entry as Parameters<typeof submissionReleasedEntry>[0]);
  }
  const reference = entry as unknown as WorkshopEntryResourceReference;
  return { ...reference, source: { ...reference.source } };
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
  const draft = snapshot.draft.data;
  const source = {
    packageId: snapshot.packageId,
    packageType: snapshot.packageType,
    baseReleaseId: snapshot.baseRelease?.releaseId ?? null,
    draft: snapshot.draft,
    assetSources: snapshot.assetSources,
  };
  const candidate = {
    package: packageIdentity(source as unknown as SubmissionProjectionSourceV1),
    summary: draft.summary,
    tags: [...draft.tags],
    dependencies: { ...draft.dependencies },
    conflicts: { ...draft.conflicts },
    openingPresets: draft.openingPresets,
    entries: Object.fromEntries(Object.entries(draft.entries).map(([entryId, entry]) => (
      [entryId, storedReleasedEntry(entry)]
    ))),
    contentVersion: draft.contentVersion,
    ordering: Object.fromEntries(Object.entries(draft.ordering).map(([key, order]) => [key, [...order]])),
    readme: draft.readme,
    styles: { ...draft.styles },
    assets: Object.fromEntries(Object.entries(draft.assets).map(([assetId, asset]) => (
      [assetId, {
        label: asset.label,
        path: asset.path,
        blobId: asset.blobId,
        source: snapshot.assetSources[assetId],
      }]
    ))),
  };
  const parsed = storedSubmissionContentDataSchema.safeParse(candidate);
  return parsed.success
    ? Object.freeze({ success: true, data: parsed.data })
    : Object.freeze({
      success: false,
      issues: Object.freeze(parsed.error.issues.map((issue) => Object.freeze({
        path: [...issue.path], message: issue.message,
      }))),
    });
}
