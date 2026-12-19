import { JSON_POINTER_PATTERN } from '@daoyuan/schema/json-pointer';
import { z } from 'zod';

import {
  assetIdSchema,
  assetPathSchemaV1,
  entryIdSchema,
} from '@daoyuan/domain/mod-content/primitives';
import { draftStylePathSchemaV1 } from '@daoyuan/domain/mod-content/draft';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import { packageIdentitySchemaV1, semverRangeSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  byWorkshopEntryContentVersion,
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryKindSchemaAt,
  type WorkshopEntryContentVersion,
  type WorkshopEntryKindAt,
} from '@daoyuan/domain/entry-content';

import {
  reviewDiffDataSchemaV1,
  reviewDiffSummarySchemaV1,
  type ReviewDiffDataV1,
  type ReviewAssetDiffV1,
  type ReviewEntryDiffV1,
  type ReviewJsonValueChangeV1,
  type ReviewRelationDiffV1,
  type ReviewTextFileDiffV1,
} from './diff';

export const WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS = Object.freeze({
  packageChanges: 32,
  relationChanges: 128,
  entryChanges: 256,
  entryFieldChanges: 256,
  valueChanges: 256,
  assetChanges: 128,
  styleChanges: 128,
  jsonPointerBytes: 512,
  metadataValueBytes: 1_024,
  relationTextBytes: 512,
  stylePathBytes: 256,
  assetLabelBytes: 1_024,
  packageIdentityFieldBytes: 512,
});

const utf8Encoder = new TextEncoder();
const hasUtf8ByteLength = (value: string, maxBytes: number) => (
  utf8Encoder.encode(value).byteLength <= maxBytes
);
const hasTransportStringByteLength = (value: string, maxBytes: number) => {
  const jsonEncodedBytes = utf8Encoder.encode(JSON.stringify(value)).byteLength - 2;
  return hasUtf8ByteLength(value, maxBytes) && jsonEncodedBytes <= maxBytes;
};
const reviewDiffJsonPointerSchema = normalizedTextSchema
  .max(WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.jsonPointerBytes)
  .regex(JSON_POINTER_PATTERN)
  .refine(
    (value) => hasTransportStringByteLength(
      value,
      WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.jsonPointerBytes,
    ),
    'Diff JSON Pointer exceeds its transport byte budget',
  );
const reviewDiffBoundedTextScalarSchema = normalizedTextSchema
  .max(WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.metadataValueBytes)
  .refine(
    (value) => hasTransportStringByteLength(
      value,
      WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.metadataValueBytes,
    ),
    'Diff metadata value exceeds its transport byte budget',
  );
const reviewDiffBoundedScalarSchema = z.union([
  reviewDiffBoundedTextScalarSchema,
  z.number().safe(),
  z.boolean(),
  z.null(),
]);
const reviewDiffBoundedRelationTextSchema = normalizedTextSchema
  .min(1)
  .max(WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.relationTextBytes)
  .refine(
    (value) => hasTransportStringByteLength(
      value,
      WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.relationTextBytes,
    ),
    'Diff relation metadata exceeds its transport byte budget',
  );
const reviewDiffBoundedSemverRangeSchema = semverRangeSchema
  .max(WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.relationTextBytes)
  .refine(
    (value) => hasTransportStringByteLength(
      value,
      WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.relationTextBytes,
    ),
    'Diff SemVer range exceeds its transport byte budget',
  );
const reviewDiffBoundedStylePathSchema = draftStylePathSchemaV1
  .max(WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.stylePathBytes)
  .refine(
    (value) => hasTransportStringByteLength(
      value,
      WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.stylePathBytes,
    ),
    'Diff style path exceeds its transport byte budget',
  );
const reviewDiffBoundedAssetLabelSchema = normalizedTextSchema
  .max(256)
  .refine(
    (value) => hasTransportStringByteLength(
      value,
      WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.assetLabelBytes,
    ),
    'Diff asset label exceeds its transport byte budget',
  );
const reviewPackageIdentityTransportSchemaV1 = packageIdentitySchemaV1
  .refine(
    (identity) => Object.values(identity).every((value) => (
      typeof value !== 'string'
      || hasTransportStringByteLength(
        value,
        WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.packageIdentityFieldBytes,
      )
    )),
    'Diff package identity exceeds its transport byte budget',
  );

const reviewBoundedValueChangeSchemaV1 = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('added'),
    pointer: reviewDiffJsonPointerSchema,
    after: reviewDiffBoundedScalarSchema,
  }),
  z.object({
    kind: z.literal('removed'),
    pointer: reviewDiffJsonPointerSchema,
    before: reviewDiffBoundedScalarSchema,
  }),
  z.object({
    kind: z.literal('changed'),
    pointer: reviewDiffJsonPointerSchema,
    before: reviewDiffBoundedScalarSchema,
    after: reviewDiffBoundedScalarSchema,
  }),
]);

const reviewEntryFieldChangeTransportSchemaV1 = z.object({
  kind: z.enum(['added', 'removed', 'changed']),
  pointer: reviewDiffJsonPointerSchema,
});

const reviewRelationDiffTransportSchemaV1 = z.object({
  kind: z.enum(['added', 'removed', 'changed']),
  relation: z.enum(['dependency', 'conflict']),
  targetId: reviewDiffBoundedRelationTextSchema,
  beforeRange: reviewDiffBoundedSemverRangeSchema.nullable(),
  afterRange: reviewDiffBoundedSemverRangeSchema.nullable(),
});

function reviewEntryDiffTransportSchema<Kind extends string>(
  kindSchema: z.ZodType<Kind>,
) {
  return z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('added'),
      entryId: entryIdSchema,
      afterType: kindSchema,
      afterIndex: z.number().int().nonnegative().safe(),
    }),
    z.object({
      kind: z.literal('removed'),
      entryId: entryIdSchema,
      beforeType: kindSchema,
      beforeIndex: z.number().int().nonnegative().safe(),
    }),
    z.object({
      kind: z.literal('changed'),
      entryId: entryIdSchema,
      beforeType: kindSchema,
      afterType: kindSchema,
      beforeIndex: z.number().int().nonnegative().safe(),
      afterIndex: z.number().int().nonnegative().safe(),
      moved: z.boolean(),
      fieldChangeCount: z.number().int().nonnegative().safe(),
      fieldChanges: z.array(reviewEntryFieldChangeTransportSchemaV1)
        .max(WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryFieldChanges),
      fieldChangesTruncated: z.boolean(),
    }).superRefine((change, context) => {
      if (change.fieldChangeCount < change.fieldChanges.length) {
        context.addIssue({
          code: 'custom',
          path: ['fieldChangeCount'],
          message: 'Entry field change count cannot be smaller than its visible projection',
        });
      }
      if (change.fieldChangesTruncated !== (change.fieldChangeCount > change.fieldChanges.length)) {
        context.addIssue({
          code: 'custom',
          path: ['fieldChangesTruncated'],
          message: 'Entry field change truncation must match its visible projection',
        });
      }
      if (!change.moved && change.fieldChangeCount === 0) {
        context.addIssue({
          code: 'custom',
          path: ['fieldChangeCount'],
          message: 'Changed entries must contain a field change or a move',
        });
      }
    }),
  ]);
}

const reviewDiffAssetTransportSchemaV1 = z.object({
  assetId: assetIdSchema,
  label: reviewDiffBoundedAssetLabelSchema,
  path: assetPathSchemaV1,
});

const reviewAssetDiffTransportSchemaV1 = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('added'),
    assetId: assetIdSchema,
    after: reviewDiffAssetTransportSchemaV1,
  }),
  z.object({
    kind: z.literal('removed'),
    assetId: assetIdSchema,
    before: reviewDiffAssetTransportSchemaV1,
  }),
  z.object({
    kind: z.literal('changed'),
    assetId: assetIdSchema,
    before: reviewDiffAssetTransportSchemaV1,
    after: reviewDiffAssetTransportSchemaV1,
    pathChange: z.object({
      before: assetPathSchemaV1,
      after: assetPathSchemaV1,
    }).nullable(),
    contentChanged: z.boolean(),
    metadataChangeCount: z.number().int().nonnegative().safe(),
    metadataChanges: z.array(reviewBoundedValueChangeSchemaV1)
      .max(WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.valueChanges),
    metadataChangesTruncated: z.boolean(),
  }).refine(
    (change) => change.pathChange !== null
      || change.contentChanged
      || change.metadataChangeCount > 0,
    { message: 'Changed assets must describe at least one author-visible change' },
  ).superRefine((change, context) => {
    if (change.metadataChangeCount < change.metadataChanges.length) {
      context.addIssue({
        code: 'custom',
        path: ['metadataChangeCount'],
        message: 'Asset metadata total cannot be smaller than its visible projection',
      });
    }
    if (
      change.metadataChangesTruncated
      !== (change.metadataChanges.length < change.metadataChangeCount)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['metadataChangesTruncated'],
        message: 'Asset metadata truncation must match its visible projection',
      });
    }
  }),
]).superRefine((change, context) => {
  const identityMatches = change.kind === 'added'
    ? change.after.assetId === change.assetId
    : change.kind === 'removed'
      ? change.before.assetId === change.assetId
      : change.before.assetId === change.assetId && change.after.assetId === change.assetId;
  if (!identityMatches) {
    context.addIssue({
      code: 'custom',
      path: ['assetId'],
      message: 'Asset change identity must match its author-visible metadata',
    });
  }
});

const reviewTextFileDiffTransportSchemaV1 = z.object({
  path: z.union([z.literal('README.md'), reviewDiffBoundedStylePathSchema]),
  kind: z.enum(['added', 'removed', 'changed']),
  beforeIndex: z.number().int().nonnegative().safe().nullable(),
  afterIndex: z.number().int().nonnegative().safe().nullable(),
  moved: z.boolean(),
  contentChanged: z.boolean(),
  beforeLineCount: z.number().int().nonnegative().safe(),
  afterLineCount: z.number().int().nonnegative().safe(),
  addedLineCount: z.number().int().nonnegative().safe(),
  removedLineCount: z.number().int().nonnegative().safe(),
  beforeByteLength: z.number().int().nonnegative().safe(),
  afterByteLength: z.number().int().nonnegative().safe(),
}).superRefine((change, context) => {
  const validIndices = change.kind === 'added'
    ? change.beforeIndex === null && change.afterIndex !== null
    : change.kind === 'removed'
      ? change.beforeIndex !== null && change.afterIndex === null
      : change.beforeIndex !== null && change.afterIndex !== null;
  if (!validIndices) {
    context.addIssue({
      code: 'custom',
      path: ['kind'],
      message: 'Text change kind must match its before and after file positions',
    });
  }
  if (!change.contentChanged && !change.moved) {
    context.addIssue({
      code: 'custom',
      path: ['contentChanged'],
      message: 'Text metadata must describe a content change or a move',
    });
  }
  if (change.path === 'README.md' && change.moved) {
    context.addIssue({
      code: 'custom',
      path: ['moved'],
      message: 'README has a fixed package-root position',
    });
  }
});

const reviewDiffSectionTransportSchemaV1 = z.object({
  totalCount: z.number().int().nonnegative().safe(),
  visibleCount: z.number().int().nonnegative().safe(),
  truncated: z.boolean(),
}).superRefine((section, context) => {
  if (section.visibleCount > section.totalCount) {
    context.addIssue({
      code: 'custom',
      path: ['visibleCount'],
      message: 'Visible diff metadata cannot exceed its authoritative total',
    });
  }
  if (section.truncated !== (section.visibleCount < section.totalCount)) {
    context.addIssue({
      code: 'custom',
      path: ['truncated'],
      message: 'Diff section truncation must match its visible and total counts',
    });
  }
});

const reviewDiffSectionsTransportSchemaV1 = z.object({
  packageChanges: reviewDiffSectionTransportSchemaV1,
  relationChanges: reviewDiffSectionTransportSchemaV1,
  entryChanges: reviewDiffSectionTransportSchemaV1,
  entryFieldChanges: reviewDiffSectionTransportSchemaV1,
  valueChanges: reviewDiffSectionTransportSchemaV1,
  assetChanges: reviewDiffSectionTransportSchemaV1,
  styleChanges: reviewDiffSectionTransportSchemaV1,
});

function reviewDiffDataTransportShape<Kind extends string>(
  kindSchema: z.ZodType<Kind>,
) {
  return z.object({
    isInitialRelease: z.boolean(),
    baselinePackage: reviewPackageIdentityTransportSchemaV1.nullable(),
    currentPackage: reviewPackageIdentityTransportSchemaV1,
    packageChanges: z.array(reviewBoundedValueChangeSchemaV1)
      .max(WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.packageChanges),
    relationChanges: z.array(reviewRelationDiffTransportSchemaV1)
      .max(WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.relationChanges),
    entryChanges: z.array(reviewEntryDiffTransportSchema(kindSchema))
      .max(WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryChanges),
    assetChanges: z.array(reviewAssetDiffTransportSchemaV1)
      .max(WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.assetChanges),
    readmeChange: reviewTextFileDiffTransportSchemaV1.nullable(),
    styleChanges: z.array(reviewTextFileDiffTransportSchemaV1)
      .max(WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.styleChanges),
    summary: reviewDiffSummarySchemaV1,
    sections: reviewDiffSectionsTransportSchemaV1,
  });
}

type ReviewDiffDataTransportShape = z.infer<
  ReturnType<typeof reviewDiffDataTransportShape<WorkshopEntryKindAt<WorkshopEntryContentVersion>>>
>;

function refineReviewDiffDataTransport(
  diff: ReviewDiffDataTransportShape,
  context: z.RefinementCtx,
): void {
  const sectionCollections = {
    packageChanges: diff.packageChanges,
    relationChanges: diff.relationChanges,
    entryChanges: diff.entryChanges,
    assetChanges: diff.assetChanges,
    styleChanges: diff.styleChanges,
  };
  for (const [key, collection] of Object.entries(sectionCollections)) {
    const section = diff.sections[key as keyof typeof sectionCollections];
    if (section.visibleCount !== collection.length) {
      context.addIssue({
        code: 'custom',
        path: ['sections', key, 'visibleCount'],
        message: 'Diff section visible count must exactly match its metadata collection',
      });
    }
  }
  const summaryTotals = {
    packageChanges: diff.summary.packageFieldChanges,
    relationChanges: diff.summary.relationChanges,
    entryChanges: diff.summary.entryChanges,
    assetChanges: diff.summary.assetChanges,
    styleChanges: diff.summary.textFileChanges - (diff.readmeChange === null ? 0 : 1),
  };
  for (const [key, totalCount] of Object.entries(summaryTotals)) {
    if (diff.sections[key as keyof typeof summaryTotals].totalCount !== totalCount) {
      context.addIssue({
        code: 'custom',
        path: ['sections', key, 'totalCount'],
        message: 'Diff section total must preserve the authoritative summary count',
      });
    }
  }
  const visibleFieldCount = diff.entryChanges.reduce(
    (total, change) => total + (change.kind === 'changed' ? change.fieldChanges.length : 0),
    0,
  );
  if (diff.sections.entryFieldChanges.visibleCount !== visibleFieldCount) {
    context.addIssue({
      code: 'custom',
      path: ['sections', 'entryFieldChanges', 'visibleCount'],
      message: 'Visible entry field total must match the globally projected pointers',
    });
  }
  if (visibleFieldCount > WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryFieldChanges) {
    context.addIssue({
      code: 'custom',
      path: ['sections', 'entryFieldChanges', 'visibleCount'],
      message: 'Visible entry field metadata exceeds its global transport budget',
    });
  }
  const visibleEntryFieldTotal = diff.entryChanges.reduce(
    (total, change) => total + (change.kind === 'changed' ? change.fieldChangeCount : 0),
    0,
  );
  if (diff.sections.entryFieldChanges.totalCount < visibleEntryFieldTotal) {
    context.addIssue({
      code: 'custom',
      path: ['sections', 'entryFieldChanges', 'totalCount'],
      message: 'Entry field total cannot be smaller than visible entry metadata',
    });
  }
  if (
    !diff.sections.entryChanges.truncated
    && diff.sections.entryFieldChanges.totalCount !== visibleEntryFieldTotal
  ) {
    context.addIssue({
      code: 'custom',
      path: ['sections', 'entryFieldChanges', 'totalCount'],
      message: 'Complete entry metadata must expose the exact field change total',
    });
  }
  const visibleValueChangeCount = diff.packageChanges.length
    + diff.assetChanges.reduce(
      (total, change) => total + (
        change.kind === 'changed' ? change.metadataChanges.length : 0
      ),
      0,
    );
  if (diff.sections.valueChanges.visibleCount !== visibleValueChangeCount) {
    context.addIssue({
      code: 'custom',
      path: ['sections', 'valueChanges', 'visibleCount'],
      message: 'Visible scalar value total must match the globally projected metadata',
    });
  }
  if (visibleValueChangeCount > WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.valueChanges) {
    context.addIssue({
      code: 'custom',
      path: ['sections', 'valueChanges', 'visibleCount'],
      message: 'Visible scalar metadata exceeds its global transport budget',
    });
  }
  const visibleValueChangeTotal = diff.summary.packageFieldChanges
    + diff.assetChanges.reduce(
      (total, change) => total + (
        change.kind === 'changed' ? change.metadataChangeCount : 0
      ),
      0,
    );
  if (diff.sections.valueChanges.totalCount < visibleValueChangeTotal) {
    context.addIssue({
      code: 'custom',
      path: ['sections', 'valueChanges', 'totalCount'],
      message: 'Scalar value total cannot be smaller than visible change metadata',
    });
  }
  if (
    !diff.sections.assetChanges.truncated
    && diff.sections.valueChanges.totalCount !== visibleValueChangeTotal
  ) {
    context.addIssue({
      code: 'custom',
      path: ['sections', 'valueChanges', 'totalCount'],
      message: 'Complete asset metadata must expose the exact scalar change total',
    });
  }
  if (diff.isInitialRelease !== (diff.baselinePackage === null)) {
    context.addIssue({
      code: 'custom',
      path: ['isInitialRelease'],
      message: 'Initial release state must be derived from the immutable baseline',
    });
  }
}

/**
 * Browser-safe diff metadata. Full before/after bodies remain server-only.
 * Shipped V1 names entry-content 1 kinds. The Review and Authoring diff
 * transports each own only the envelope around it.
 */
export const reviewDiffDataTransportSchemaV1 = reviewDiffDataTransportShape(workshopEntryKindSchemaAt(1))
  .superRefine(refineReviewDiffDataTransport);
/**
 * V2 names its entry-content version (`contentVersion`) and the kinds of that
 * version; a reader rejects a version it does not know.
 */
export const reviewDiffDataTransportSchemaV2 = byWorkshopEntryContentVersion(
  (version: WorkshopEntryContentVersion) => reviewDiffDataTransportShape(workshopEntryKindSchemaAt(version))
    .extend({ contentVersion: z.literal(version) })
    .superRefine(refineReviewDiffDataTransport),
);

type ReviewBoundedValueChangeV1 = z.infer<
  typeof reviewBoundedValueChangeSchemaV1
>;
type ValueProjectionBudget = { visibleCount: number };

function sectionVisibility(totalCount: number, visibleCount: number) {
  return {
    totalCount,
    visibleCount,
    truncated: visibleCount < totalCount,
  };
}

function projectVisibleCollection<Input, Output>(
  source: readonly Input[],
  limit: number,
  project: (value: Input) => Output | null,
) {
  const items: Output[] = [];
  for (const value of source) {
    if (items.length >= limit) break;
    const projected = project(value);
    if (projected !== null) items.push(projected);
  }
  return {
    items,
    section: sectionVisibility(source.length, items.length),
  };
}

function projectBoundedValueChange(
  change: ReviewJsonValueChangeV1,
  budget: ValueProjectionBudget,
): ReviewBoundedValueChangeV1 | null {
  if (budget.visibleCount >= WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.valueChanges) {
    return null;
  }
  let candidate: unknown;
  if (change.kind === 'added') {
    candidate = {
      kind: change.kind,
      pointer: change.pointer,
      after: change.after,
    };
  } else if (change.kind === 'removed') {
    candidate = {
      kind: change.kind,
      pointer: change.pointer,
      before: change.before,
    };
  } else {
    candidate = {
      kind: change.kind,
      pointer: change.pointer,
      before: change.before,
      after: change.after,
    };
  }
  const parsed = reviewBoundedValueChangeSchemaV1.safeParse(candidate);
  if (!parsed.success) return null;
  budget.visibleCount += 1;
  return parsed.data;
}

type EntryFieldProjectionBudget = { visibleCount: number };

function projectEntryChange(
  change: ReviewEntryDiffV1,
  fieldBudget: EntryFieldProjectionBudget,
) {
  if (change.kind === 'added') {
    return {
      kind: change.kind,
      entryId: change.entryId,
      afterType: change.after.type,
      afterIndex: change.afterIndex,
    };
  }
  if (change.kind === 'removed') {
    return {
      kind: change.kind,
      entryId: change.entryId,
      beforeType: change.before.type,
      beforeIndex: change.beforeIndex,
    };
  }
  const fieldChanges: z.infer<typeof reviewEntryFieldChangeTransportSchemaV1>[] = [];
  for (const field of change.fields) {
    if (
      fieldBudget.visibleCount
      >= WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryFieldChanges
    ) break;
    const parsed = reviewEntryFieldChangeTransportSchemaV1.safeParse({
      kind: field.kind,
      pointer: field.pointer,
    });
    if (!parsed.success) continue;
    fieldChanges.push(parsed.data);
    fieldBudget.visibleCount += 1;
  }
  return {
    kind: change.kind,
    entryId: change.entryId,
    beforeType: change.beforeType,
    afterType: change.afterType,
    beforeIndex: change.beforeIndex,
    afterIndex: change.afterIndex,
    moved: change.moved,
    fieldChangeCount: change.fields.length,
    fieldChanges,
    fieldChangesTruncated: change.fields.length > fieldChanges.length,
  };
}

function projectRelationChange(change: ReviewRelationDiffV1) {
  const parsed = reviewRelationDiffTransportSchemaV1.safeParse({
    kind: change.kind,
    relation: change.relation,
    targetId: change.targetId,
    beforeRange: change.beforeRange,
    afterRange: change.afterRange,
  });
  return parsed.success ? parsed.data : null;
}

function visibleAsset(asset: Readonly<{
  assetId: string;
  label: string;
  path: string;
}>) {
  return {
    assetId: asset.assetId,
    label: asset.label,
    path: asset.path,
  };
}

function projectAssetChange(
  change: ReviewAssetDiffV1,
  valueBudget: ValueProjectionBudget,
) {
  const initialVisibleValueCount = valueBudget.visibleCount;
  let candidate: unknown;
  if (change.kind === 'added') {
    candidate = { kind: change.kind, assetId: change.assetId, after: visibleAsset(change.after) };
  } else if (change.kind === 'removed') {
    candidate = { kind: change.kind, assetId: change.assetId, before: visibleAsset(change.before) };
  } else {
    const metadataChanges: ReviewBoundedValueChangeV1[] = [];
    for (const metadataChange of change.metadataChanges) {
      if (
        valueBudget.visibleCount
        >= WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.valueChanges
      ) break;
      const projected = projectBoundedValueChange(metadataChange, valueBudget);
      if (projected !== null) metadataChanges.push(projected);
    }
    candidate = {
      kind: change.kind,
      assetId: change.assetId,
      before: visibleAsset(change.before),
      after: visibleAsset(change.after),
      pathChange: change.pathChange,
      contentChanged: change.contentChange !== null,
      metadataChangeCount: change.metadataChanges.length,
      metadataChanges,
      metadataChangesTruncated: metadataChanges.length < change.metadataChanges.length,
    };
  }
  const parsed = reviewAssetDiffTransportSchemaV1.safeParse(candidate);
  if (parsed.success) return parsed.data;
  valueBudget.visibleCount = initialVisibleValueCount;
  return null;
}

function projectTextFileChange(change: ReviewTextFileDiffV1) {
  let beforeLineCount = 0;
  let afterLineCount = 0;
  let addedLineCount = 0;
  let removedLineCount = 0;
  let beforeByteLength = 0;
  let afterByteLength = 0;
  let contentChanged = change.kind !== 'changed';

  for (const part of change.parts) {
    const byteLength = utf8Encoder.encode(part.value).byteLength;
    if (part.kind !== 'added') {
      beforeLineCount += part.lineCount;
      beforeByteLength += byteLength;
    }
    if (part.kind !== 'removed') {
      afterLineCount += part.lineCount;
      afterByteLength += byteLength;
    }
    if (part.kind === 'added') {
      addedLineCount += part.lineCount;
      contentChanged = true;
    }
    if (part.kind === 'removed') {
      removedLineCount += part.lineCount;
      contentChanged = true;
    }
  }

  return {
    path: change.path,
    kind: change.kind,
    beforeIndex: change.beforeIndex,
    afterIndex: change.afterIndex,
    moved: change.moved,
    contentChanged,
    beforeLineCount,
    afterLineCount,
    addedLineCount,
    removedLineCount,
    beforeByteLength,
    afterByteLength,
  };
}

export function projectReviewDiffDataTransport(
  raw: ReviewDiffDataV1,
): ReviewDiffDataTransport {
  const diff = reviewDiffDataSchemaV1.parse(raw);
  const valueBudget: ValueProjectionBudget = { visibleCount: 0 };
  const valueChangeTotal = diff.packageChanges.length
    + diff.assetChanges.reduce(
      (total, change) => total + (
        change.kind === 'changed' ? change.metadataChanges.length : 0
      ),
      0,
  );
  const packageChanges = projectVisibleCollection(
    diff.packageChanges,
    WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.packageChanges,
    (change) => projectBoundedValueChange(change, valueBudget),
  );
  const relationChanges = projectVisibleCollection(
    diff.relationChanges,
    WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.relationChanges,
    projectRelationChange,
  );
  const fieldBudget: EntryFieldProjectionBudget = { visibleCount: 0 };
  const entryFieldTotal = diff.entryChanges.reduce(
    (total, change) => total + (change.kind === 'changed' ? change.fields.length : 0),
    0,
  );
  const entryChanges = projectVisibleCollection(
    diff.entryChanges,
    WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryChanges,
    (change) => projectEntryChange(change, fieldBudget),
  );
  const assetChanges = projectVisibleCollection(
    diff.assetChanges,
    WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.assetChanges,
    (change) => projectAssetChange(change, valueBudget),
  );
  const readmeChange = diff.readmeChange === null
    ? null
    : reviewTextFileDiffTransportSchemaV1.parse(
        projectTextFileChange(diff.readmeChange),
      );
  const styleChanges = projectVisibleCollection(
    diff.styleChanges,
    WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.styleChanges,
    (change) => {
      const parsed = reviewTextFileDiffTransportSchemaV1.safeParse(
        projectTextFileChange(change),
      );
      return parsed.success ? parsed.data : null;
    },
  );

  return reviewDiffDataTransportSchemaV2.parse({
    contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
    isInitialRelease: diff.isInitialRelease,
    baselinePackage: diff.baselinePackage,
    currentPackage: diff.currentPackage,
    packageChanges: packageChanges.items,
    relationChanges: relationChanges.items,
    entryChanges: entryChanges.items,
    assetChanges: assetChanges.items,
    readmeChange,
    styleChanges: styleChanges.items,
    summary: diff.summary,
    sections: {
      packageChanges: packageChanges.section,
      relationChanges: relationChanges.section,
      entryChanges: entryChanges.section,
      entryFieldChanges: sectionVisibility(entryFieldTotal, fieldBudget.visibleCount),
      valueChanges: sectionVisibility(valueChangeTotal, valueBudget.visibleCount),
      assetChanges: assetChanges.section,
      styleChanges: styleChanges.section,
    },
  });
}

export type ReviewDiffDataTransportV1 = z.infer<
  typeof reviewDiffDataTransportSchemaV1
>;
export type ReviewDiffDataTransport = z.infer<
  typeof reviewDiffDataTransportSchemaV2
>;
