import { JSON_POINTER_PATTERN } from '@daoyuan/schema/json-pointer';
import * as z from 'zod';

import {
  assetIdSchema,
  assetPathSchemaV1,
  blobIdSchema,
  entryIdSchema,
  stylePathSchemaV1,
  workshopRelationKindSchema,
} from '@daoyuan/domain/mod-content/primitives';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import { packageIdentitySchemaV1 } from '@daoyuan/domain/mod-content/manifest';
import { semverRangeSchema } from '@daoyuan/domain/mod-content/semver-policy';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryKindSchemaAt,
} from '@daoyuan/domain/entry-content';

const jsonPointerSchema = z.string().regex(JSON_POINTER_PATTERN);

export const reviewJsonValueChangeSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('added'),
    pointer: jsonPointerSchema,
    after: z.json(),
  }),
  z.strictObject({
    kind: z.literal('removed'),
    pointer: jsonPointerSchema,
    before: z.json(),
  }),
  z.strictObject({
    kind: z.literal('changed'),
    pointer: jsonPointerSchema,
    before: z.json(),
    after: z.json(),
  }),
]);

const reviewTextDiffPartSchemaV1 = z.strictObject({
  kind: z.enum(['equal', 'added', 'removed']),
  value: normalizedTextSchema.min(1),
  lineCount: z.number().int().nonnegative().safe(),
});

/** An added file has no earlier position, a removed one no later position. */
export function textFileChangeMatchesPositions(change: Readonly<{
  kind: 'added' | 'removed' | 'changed';
  beforeIndex: number | null;
  afterIndex: number | null;
}>): boolean {
  return (change.beforeIndex === null) === (change.kind === 'added')
    && (change.afterIndex === null) === (change.kind === 'removed');
}

const reviewTextFileDiffSchemaV1 = z.strictObject({
  path: z.union([z.literal('README.md'), stylePathSchemaV1]),
  kind: z.enum(['added', 'removed', 'changed']),
  beforeIndex: z.number().int().nonnegative().safe().nullable(),
  afterIndex: z.number().int().nonnegative().safe().nullable(),
  moved: z.boolean(),
  parts: z.array(reviewTextDiffPartSchemaV1),
}).superRefine((change, context) => {
  if (!textFileChangeMatchesPositions(change)) {
    context.addIssue({
      code: 'custom',
      path: ['kind'],
      message: 'Text change kind must match its before and after file positions',
    });
  }
  // A move is relative to the other files, so its index can stay the same.
  if (change.moved && change.kind !== 'changed') {
    context.addIssue({
      code: 'custom',
      path: ['moved'],
      message: 'Only an existing file can be marked moved',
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

const reviewRelationDiffSchemaV1 = z.strictObject({
  kind: z.enum(['added', 'removed', 'changed']),
  relation: workshopRelationKindSchema,
  targetId: workshopNormalizedLabelSchema,
  beforeRange: semverRangeSchema.nullable(),
  afterRange: semverRangeSchema.nullable(),
}).superRefine((change, context) => {
  const validRanges = change.kind === 'added'
    ? change.beforeRange === null && change.afterRange !== null
    : change.kind === 'removed'
      ? change.beforeRange !== null && change.afterRange === null
      : change.beforeRange !== null && change.afterRange !== null
        && change.beforeRange !== change.afterRange;
  if (!validRanges) {
    context.addIssue({
      code: 'custom',
      path: ['kind'],
      message: 'Relation change kind must match distinct before and after ranges',
    });
  }
});

/**
 * The full content diff is computed per request on the server and never
 * persisted or sent as is; browser and agent surfaces receive versioned bounded
 * projections. Script bodies diff like every other entry: code, `info`,
 * buttons and settings are JSON values at their own pointers, and `data`
 * reports each changed member, so a replaced `data` is always visible.
 */
const entryKindSchema = workshopEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);

export const projectedEntrySchemaV1 = z.strictObject({
  entryId: entryIdSchema,
  type: entryKindSchema,
  /** Absent for an addition; a replacement's `content` holds its target and edits. */
  operation: z.literal('replace').optional(),
  content: z.json(),
});

export const reviewEntryDiffSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('added'),
    entryId: entryIdSchema,
    afterIndex: z.number().int().nonnegative().safe(),
    after: projectedEntrySchemaV1,
  }),
  z.strictObject({
    kind: z.literal('removed'),
    entryId: entryIdSchema,
    beforeIndex: z.number().int().nonnegative().safe(),
    before: projectedEntrySchemaV1,
  }),
  z.strictObject({
    kind: z.literal('changed'),
    entryId: entryIdSchema,
    beforeType: entryKindSchema,
    afterType: entryKindSchema,
    beforeIndex: z.number().int().nonnegative().safe(),
    afterIndex: z.number().int().nonnegative().safe(),
    moved: z.boolean(),
    fields: z.array(reviewJsonValueChangeSchemaV1),
  }),
]).superRefine((change, context) => {
  if (
    (change.kind === 'added' && change.after.entryId !== change.entryId)
    || (change.kind === 'removed' && change.before.entryId !== change.entryId)
  ) {
    context.addIssue({
      code: 'custom',
      path: [change.kind === 'added' ? 'after' : 'before', 'entryId'],
      message: 'Entry change identity must match its projected content',
    });
  }
  if (change.kind === 'changed' && !change.moved && change.fields.length === 0) {
    context.addIssue({
      code: 'custom',
      path: ['fields'],
      message: 'Changed entries must contain a field change or a move',
    });
  }
});

export const projectedAssetSchemaV1 = z.strictObject({
  assetId: assetIdSchema,
  label: workshopNormalizedLabelSchema,
  path: assetPathSchemaV1,
  blobId: blobIdSchema,
});

/** Every side of an asset change is the asset it names. */
export function assetChangeMatchesIdentity(change: Readonly<{
  assetId: string;
  before?: Readonly<{ assetId: string }>;
  after?: Readonly<{ assetId: string }>;
}>): boolean {
  return [change.before, change.after].every((asset) => asset === undefined || asset.assetId === change.assetId);
}

const reviewAssetDiffSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('added'),
    assetId: assetIdSchema,
    after: projectedAssetSchemaV1,
  }),
  z.strictObject({
    kind: z.literal('removed'),
    assetId: assetIdSchema,
    before: projectedAssetSchemaV1,
  }),
  z.strictObject({
    kind: z.literal('changed'),
    assetId: assetIdSchema,
    before: projectedAssetSchemaV1,
    after: projectedAssetSchemaV1,
    pathChange: z.strictObject({
      before: assetPathSchemaV1,
      after: assetPathSchemaV1,
    }).nullable(),
    contentChange: z.strictObject({
      before: blobIdSchema,
      after: blobIdSchema,
    }).nullable(),
    metadataChanges: z.array(reviewJsonValueChangeSchemaV1),
  }).refine(
    (change) => change.pathChange !== null
      || change.contentChange !== null
      || change.metadataChanges.length > 0,
    { message: 'Changed assets must describe at least one concrete change' },
  ),
]).superRefine((change, context) => {
  if (!assetChangeMatchesIdentity(change)) {
    context.addIssue({
      code: 'custom',
      path: ['assetId'],
      message: 'Asset change identity must match its projected content',
    });
  }
});

export const reviewDiffSummarySchemaV1 = z.strictObject({
  packageFieldChanges: z.number().int().nonnegative().safe(),
  relationChanges: z.number().int().nonnegative().safe(),
  entryChanges: z.number().int().nonnegative().safe(),
  assetChanges: z.number().int().nonnegative().safe(),
  textFileChanges: z.number().int().nonnegative().safe(),
});

export type ReviewDiffSummaryV1 = z.infer<typeof reviewDiffSummarySchemaV1>;

/**
 * What the diff engine promises. Its tests check every result against this;
 * a request never parses what the engine just computed.
 */
export const reviewDiffDataSchemaV1 = z.object({
  isInitialRelease: z.boolean(),
  baselinePackage: packageIdentitySchemaV1.nullable(),
  currentPackage: packageIdentitySchemaV1,
  packageChanges: z.array(reviewJsonValueChangeSchemaV1),
  relationChanges: z.array(reviewRelationDiffSchemaV1),
  entryChanges: z.array(reviewEntryDiffSchemaV1),
  assetChanges: z.array(reviewAssetDiffSchemaV1),
  readmeChange: reviewTextFileDiffSchemaV1.nullable(),
  styleChanges: z.array(reviewTextFileDiffSchemaV1),
  summary: reviewDiffSummarySchemaV1,
}).superRefine((diff, context) => {
  const actual = {
    packageFieldChanges: diff.packageChanges.length,
    relationChanges: diff.relationChanges.length,
    entryChanges: diff.entryChanges.length,
    assetChanges: diff.assetChanges.length,
    textFileChanges: diff.styleChanges.length + (diff.readmeChange === null ? 0 : 1),
  };
  for (const [key, value] of Object.entries(actual)) {
    if (diff.summary[key as keyof typeof actual] !== value) {
      context.addIssue({
        code: 'custom',
        path: ['summary', key],
        message: 'Diff summary must exactly match its stable change collections',
      });
    }
  }
  if (diff.isInitialRelease !== (diff.baselinePackage === null)) {
    context.addIssue({
      code: 'custom',
      path: ['isInitialRelease'],
      message: 'Initial release state must be derived from the immutable baseline',
    });
  }
});

export type ReviewJsonValueChangeV1 = z.infer<typeof reviewJsonValueChangeSchemaV1>;
export type ReviewTextFileDiffV1 = z.infer<typeof reviewTextFileDiffSchemaV1>;
export type ReviewRelationDiffV1 = z.infer<typeof reviewRelationDiffSchemaV1>;
export type ReviewEntryDiffV1 = z.infer<typeof reviewEntryDiffSchemaV1>;
export type ReviewAssetDiffV1 = z.infer<typeof reviewAssetDiffSchemaV1>;
export type ReviewDiffDataV1 = z.infer<typeof reviewDiffDataSchemaV1>;
