import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  assetIdSchema,
  assetPathSchemaV1,
  draftStylePathSchemaV1,
  entryIdSchema,
  normalizedTextSchema,
  packageIdentitySchemaV1,
  semverRangeSchema,
} from '@/modules/content/domain';
import {
  reviewDiffDataSchemaV1,
  reviewDiffSummarySchemaV1,
  type ReviewAssetDiffV1,
  type ReviewEntryDiffV1,
  type ReviewJsonValueChangeV1,
  type ReviewRelationDiffV1,
  type ReviewTextFileDiffV1,
} from '@/modules/review/domain';

import {
  WorkshopAuthoringCommandSchemaVersion,
  workshopDraftIdSchema,
} from './contracts';

export const WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS = Object.freeze({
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
const authoringDiffJsonPointerSchema = normalizedTextSchema
  .max(WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.jsonPointerBytes)
  .regex(/^(?:\/(?:[^~/]|~0|~1)*)*$/u)
  .refine(
    (value) => hasTransportStringByteLength(
      value,
      WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.jsonPointerBytes,
    ),
    'Diff JSON Pointer exceeds its transport byte budget',
  );
const authoringDiffBoundedTextScalarSchema = normalizedTextSchema
  .max(WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.metadataValueBytes)
  .refine(
    (value) => hasTransportStringByteLength(
      value,
      WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.metadataValueBytes,
    ),
    'Diff metadata value exceeds its transport byte budget',
  );
const authoringDiffBoundedScalarSchema = z.union([
  authoringDiffBoundedTextScalarSchema,
  z.number().safe(),
  z.boolean(),
  z.null(),
]);
const authoringDiffBoundedRelationTextSchema = normalizedTextSchema
  .min(1)
  .max(WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.relationTextBytes)
  .refine(
    (value) => hasTransportStringByteLength(
      value,
      WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.relationTextBytes,
    ),
    'Diff relation metadata exceeds its transport byte budget',
  );
const authoringDiffBoundedSemverRangeSchema = semverRangeSchema
  .max(WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.relationTextBytes)
  .refine(
    (value) => hasTransportStringByteLength(
      value,
      WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.relationTextBytes,
    ),
    'Diff SemVer range exceeds its transport byte budget',
  );
const authoringDiffBoundedStylePathSchema = draftStylePathSchemaV1
  .max(WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.stylePathBytes)
  .refine(
    (value) => hasTransportStringByteLength(
      value,
      WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.stylePathBytes,
    ),
    'Diff style path exceeds its transport byte budget',
  );
const authoringDiffBoundedAssetLabelSchema = normalizedTextSchema
  .max(256)
  .refine(
    (value) => hasTransportStringByteLength(
      value,
      WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.assetLabelBytes,
    ),
    'Diff asset label exceeds its transport byte budget',
  );
const workshopAuthoringPackageIdentityTransportSchemaV1 = packageIdentitySchemaV1
  .refine(
    (identity) => Object.values(identity).every((value) => (
      typeof value !== 'string'
      || hasTransportStringByteLength(
        value,
        WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.packageIdentityFieldBytes,
      )
    )),
    'Diff package identity exceeds its transport byte budget',
  );

/** The revision pins the diff to the same CAS identity shown by the editor. */
export const workshopAuthoringDraftDiffReadModelSchemaV1 = z.strictObject({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  baseReleaseId: z.uuidv7().nullable(),
  diff: reviewDiffDataSchemaV1,
});

const workshopAuthoringBoundedValueChangeSchemaV1 = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('added'),
    pointer: authoringDiffJsonPointerSchema,
    after: authoringDiffBoundedScalarSchema,
  }),
  z.object({
    kind: z.literal('removed'),
    pointer: authoringDiffJsonPointerSchema,
    before: authoringDiffBoundedScalarSchema,
  }),
  z.object({
    kind: z.literal('changed'),
    pointer: authoringDiffJsonPointerSchema,
    before: authoringDiffBoundedScalarSchema,
    after: authoringDiffBoundedScalarSchema,
  }),
]);

const workshopAuthoringEntryFieldChangeSchemaV1 = z.object({
  kind: z.enum(['added', 'removed', 'changed']),
  pointer: authoringDiffJsonPointerSchema,
});

const workshopAuthoringRelationDiffSchemaV1 = z.object({
  kind: z.enum(['added', 'removed', 'changed']),
  relation: z.enum(['dependency', 'conflict']),
  targetId: authoringDiffBoundedRelationTextSchema,
  beforeRange: authoringDiffBoundedSemverRangeSchema.nullable(),
  afterRange: authoringDiffBoundedSemverRangeSchema.nullable(),
});

const workshopAuthoringEntryDiffSchemaV1 = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('added'),
    entryId: entryIdSchema,
    afterType: z.enum(['worldbook', 'character', 'regex']),
    afterIndex: z.number().int().nonnegative().safe(),
  }),
  z.object({
    kind: z.literal('removed'),
    entryId: entryIdSchema,
    beforeType: z.enum(['worldbook', 'character', 'regex']),
    beforeIndex: z.number().int().nonnegative().safe(),
  }),
  z.object({
    kind: z.literal('changed'),
    entryId: entryIdSchema,
    beforeType: z.enum(['worldbook', 'character', 'regex']),
    afterType: z.enum(['worldbook', 'character', 'regex']),
    beforeIndex: z.number().int().nonnegative().safe(),
    afterIndex: z.number().int().nonnegative().safe(),
    moved: z.boolean(),
    fieldChangeCount: z.number().int().nonnegative().safe(),
    fieldChanges: z.array(workshopAuthoringEntryFieldChangeSchemaV1)
      .max(WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.entryFieldChanges),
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

const workshopAuthoringDiffAssetSchemaV1 = z.object({
  assetId: assetIdSchema,
  label: authoringDiffBoundedAssetLabelSchema,
  path: assetPathSchemaV1,
});

const workshopAuthoringAssetDiffSchemaV1 = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('added'),
    assetId: assetIdSchema,
    after: workshopAuthoringDiffAssetSchemaV1,
  }),
  z.object({
    kind: z.literal('removed'),
    assetId: assetIdSchema,
    before: workshopAuthoringDiffAssetSchemaV1,
  }),
  z.object({
    kind: z.literal('changed'),
    assetId: assetIdSchema,
    before: workshopAuthoringDiffAssetSchemaV1,
    after: workshopAuthoringDiffAssetSchemaV1,
    pathChange: z.object({
      before: assetPathSchemaV1,
      after: assetPathSchemaV1,
    }).nullable(),
    contentChanged: z.boolean(),
    metadataChangeCount: z.number().int().nonnegative().safe(),
    metadataChanges: z.array(workshopAuthoringBoundedValueChangeSchemaV1)
      .max(WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.valueChanges),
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

const workshopAuthoringTextFileDiffSchemaV1 = z.object({
  path: z.union([z.literal('README.md'), authoringDiffBoundedStylePathSchema]),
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

const workshopAuthoringDiffSectionSchemaV1 = z.object({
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

const workshopAuthoringDiffSectionsSchemaV1 = z.object({
  packageChanges: workshopAuthoringDiffSectionSchemaV1,
  relationChanges: workshopAuthoringDiffSectionSchemaV1,
  entryChanges: workshopAuthoringDiffSectionSchemaV1,
  entryFieldChanges: workshopAuthoringDiffSectionSchemaV1,
  valueChanges: workshopAuthoringDiffSectionSchemaV1,
  assetChanges: workshopAuthoringDiffSectionSchemaV1,
  styleChanges: workshopAuthoringDiffSectionSchemaV1,
});

/** Browser-safe diff metadata. Full before/after bodies remain server-only. */
export const workshopAuthoringDiffDataTransportSchemaV1 = z.object({
  isInitialRelease: z.boolean(),
  baselinePackage: workshopAuthoringPackageIdentityTransportSchemaV1.nullable(),
  currentPackage: workshopAuthoringPackageIdentityTransportSchemaV1,
  packageChanges: z.array(workshopAuthoringBoundedValueChangeSchemaV1)
    .max(WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.packageChanges),
  relationChanges: z.array(workshopAuthoringRelationDiffSchemaV1)
    .max(WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.relationChanges),
  entryChanges: z.array(workshopAuthoringEntryDiffSchemaV1)
    .max(WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.entryChanges),
  assetChanges: z.array(workshopAuthoringAssetDiffSchemaV1)
    .max(WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.assetChanges),
  readmeChange: workshopAuthoringTextFileDiffSchemaV1.nullable(),
  styleChanges: z.array(workshopAuthoringTextFileDiffSchemaV1)
    .max(WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.styleChanges),
  summary: reviewDiffSummarySchemaV1,
  sections: workshopAuthoringDiffSectionsSchemaV1,
}).superRefine((diff, context) => {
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
  if (visibleFieldCount > WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.entryFieldChanges) {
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
  if (visibleValueChangeCount > WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.valueChanges) {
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
});

export const workshopAuthoringDraftDiffTransportSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  diff: workshopAuthoringDiffDataTransportSchemaV1,
});

export const workshopAuthoringDraftDiffTransportResponseSchemaV1 =
  createEnvelopeSchema(
    WorkshopAuthoringCommandSchemaVersion,
    workshopAuthoringDraftDiffTransportSchemaV1,
  );

type AuthoringBoundedValueChangeV1 = z.infer<
  typeof workshopAuthoringBoundedValueChangeSchemaV1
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
): AuthoringBoundedValueChangeV1 | null {
  if (budget.visibleCount >= WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.valueChanges) {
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
  const parsed = workshopAuthoringBoundedValueChangeSchemaV1.safeParse(candidate);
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
  const fieldChanges: z.infer<typeof workshopAuthoringEntryFieldChangeSchemaV1>[] = [];
  for (const { kind, pointer } of change.fields) {
    if (
      fieldBudget.visibleCount
      >= WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.entryFieldChanges
    ) break;
    const parsed = workshopAuthoringEntryFieldChangeSchemaV1.safeParse({ kind, pointer });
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
  const parsed = workshopAuthoringRelationDiffSchemaV1.safeParse({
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
    const metadataChanges: AuthoringBoundedValueChangeV1[] = [];
    for (const metadataChange of change.metadataChanges) {
      if (
        valueBudget.visibleCount
        >= WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.valueChanges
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
  const parsed = workshopAuthoringAssetDiffSchemaV1.safeParse(candidate);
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

export function projectWorkshopAuthoringDraftDiffTransport(
  raw: WorkshopAuthoringDraftDiffReadModelV1,
): WorkshopAuthoringDraftDiffTransportV1 {
  const model = workshopAuthoringDraftDiffReadModelSchemaV1.parse(raw);
  const valueBudget: ValueProjectionBudget = { visibleCount: 0 };
  const valueChangeTotal = model.diff.packageChanges.length
    + model.diff.assetChanges.reduce(
      (total, change) => total + (
        change.kind === 'changed' ? change.metadataChanges.length : 0
      ),
      0,
    );
  const packageChanges = projectVisibleCollection(
    model.diff.packageChanges,
    WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.packageChanges,
    (change) => projectBoundedValueChange(change, valueBudget),
  );
  const relationChanges = projectVisibleCollection(
    model.diff.relationChanges,
    WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.relationChanges,
    projectRelationChange,
  );
  const fieldBudget: EntryFieldProjectionBudget = { visibleCount: 0 };
  const entryFieldTotal = model.diff.entryChanges.reduce(
    (total, change) => total + (change.kind === 'changed' ? change.fields.length : 0),
    0,
  );
  const entryChanges = projectVisibleCollection(
    model.diff.entryChanges,
    WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.entryChanges,
    (change) => projectEntryChange(change, fieldBudget),
  );
  const assetChanges = projectVisibleCollection(
    model.diff.assetChanges,
    WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.assetChanges,
    (change) => projectAssetChange(change, valueBudget),
  );
  const readmeChange = model.diff.readmeChange === null
    ? null
    : workshopAuthoringTextFileDiffSchemaV1.parse(
        projectTextFileChange(model.diff.readmeChange),
      );
  const styleChanges = projectVisibleCollection(
    model.diff.styleChanges,
    WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS.styleChanges,
    (change) => {
      const parsed = workshopAuthoringTextFileDiffSchemaV1.safeParse(
        projectTextFileChange(change),
      );
      return parsed.success ? parsed.data : null;
    },
  );

  return workshopAuthoringDraftDiffTransportSchemaV1.parse({
    draftId: model.draftId,
    revision: model.revision,
    diff: {
      isInitialRelease: model.diff.isInitialRelease,
      baselinePackage: model.diff.baselinePackage,
      currentPackage: model.diff.currentPackage,
      packageChanges: packageChanges.items,
      relationChanges: relationChanges.items,
      entryChanges: entryChanges.items,
      assetChanges: assetChanges.items,
      readmeChange,
      styleChanges: styleChanges.items,
      summary: model.diff.summary,
      sections: {
        packageChanges: packageChanges.section,
        relationChanges: relationChanges.section,
        entryChanges: entryChanges.section,
        entryFieldChanges: sectionVisibility(entryFieldTotal, fieldBudget.visibleCount),
        valueChanges: sectionVisibility(valueChangeTotal, valueBudget.visibleCount),
        assetChanges: assetChanges.section,
        styleChanges: styleChanges.section,
      },
    },
  });
}

export type WorkshopAuthoringDraftDiffReadModelV1 = z.infer<
  typeof workshopAuthoringDraftDiffReadModelSchemaV1
>;
export type WorkshopAuthoringDiffDataTransportV1 = z.infer<
  typeof workshopAuthoringDiffDataTransportSchemaV1
>;
export type WorkshopAuthoringDraftDiffTransportV1 = z.infer<
  typeof workshopAuthoringDraftDiffTransportSchemaV1
>;
