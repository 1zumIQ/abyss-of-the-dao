import 'server-only';

import { z } from 'zod';
import { openingPresetContentMapSchema } from '@daoyuan/catalog/opening/contracts';

import {
  assetIdSchema,
  assetPathSchemaV1,
  blobIdSchema,
  dlcPackageSchemaV1,
  draftStylePathSchemaV1,
  entryIdSchema,
  labelSchema,
  normalizedTextSchema,
  modPackageSchemaV1,
  semverRangeSchema,
} from '@/modules/content/domain';
import {
  submissionContentDataSchemaV2,
  type SubmissionContentDataV2,
} from '@/modules/validation/domain';

function compareBinaryText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

const reviewDiffRelationProjectionSchemaV1 = z.strictObject({
  relationId: z.string().min(1),
  relation: z.enum(['dependency', 'conflict']),
  targetId: labelSchema,
  range: semverRangeSchema,
});

const reviewDiffEntryProjectionSchemaV1 = z.strictObject({
  entryId: entryIdSchema,
  type: z.enum(['worldbook', 'character', 'regex']),
  content: z.json(),
  orderGroup: z.enum(['worldbook', 'regex']),
  order: z.number().int().nonnegative().safe(),
});

const reviewDiffAssetProjectionSchemaV1 = z.strictObject({
  assetId: assetIdSchema,
  label: labelSchema,
  path: assetPathSchemaV1,
  blobId: blobIdSchema,
});

const reviewDiffStyleProjectionSchemaV1 = z.strictObject({
  path: draftStylePathSchemaV1,
  content: normalizedTextSchema,
  order: z.number().int().nonnegative().safe(),
});

export const reviewDiffProjectionSchemaV1 = z.strictObject({
  package: z.discriminatedUnion('type', [
    z.strictObject({
      ...dlcPackageSchemaV1.shape,
      summary: labelSchema,
      tags: submissionContentDataSchemaV2.shape.tags,
    }),
    z.strictObject({
      ...modPackageSchemaV1.shape,
      summary: labelSchema,
      tags: submissionContentDataSchemaV2.shape.tags,
    }),
  ]),
  relations: z.array(reviewDiffRelationProjectionSchemaV1),
  entries: z.array(reviewDiffEntryProjectionSchemaV1),
  assets: z.array(reviewDiffAssetProjectionSchemaV1),
  readme: normalizedTextSchema.nullable(),
  styles: z.array(reviewDiffStyleProjectionSchemaV1),
  openingPresets: openingPresetContentMapSchema.default({}),
  openingPresetOrder: z.array(entryIdSchema).default([]),
});

function projectRelations(
  relations: SubmissionContentDataV2['dependencies'],
  relation: 'dependency' | 'conflict',
) {
  return Object.entries(relations)
    .sort(([left], [right]) => compareBinaryText(left, right))
    .map(([targetId, range]) => ({
      relationId: `${relation}:${targetId}`,
      relation,
      targetId,
      range,
    }));
}

/**
 * Builds a read-only, identity-stable projection shared by author and reviewer
 * diff views. The owner has already decoded submission content; this pure
 * projection sorts newly created collections and never changes source data.
 */
export function projectSubmissionForReviewDiff(
  input: SubmissionContentDataV2,
): ReviewDiffProjectionV1 {
  const submission = input;
  const orderedEntryIds = [
    ...submission.ordering.worldbookOrder,
    ...submission.ordering.regexOrder,
  ];
  const regexIds = new Set(submission.ordering.regexOrder);

  return {
    package: {
      ...submission.package,
      summary: submission.summary,
      tags: submission.tags,
    },
    relations: [
      ...projectRelations(submission.dependencies, 'dependency'),
      ...projectRelations(submission.conflicts, 'conflict'),
    ],
    entries: orderedEntryIds.map((entryId, order) => {
      const entry = submission.entries[entryId];
      if (!entry) {
        throw new TypeError(`Submission ordering references missing entry ${entryId}`);
      }
      return {
        entryId,
        type: entry.type,
        content: entry.content,
        orderGroup: regexIds.has(entryId) ? 'regex' : 'worldbook',
        order,
      };
    }),
    assets: Object.entries(submission.assets)
      .sort(([left], [right]) => compareBinaryText(left, right))
      .map(([assetId, asset]) => ({
        assetId,
        label: asset.label,
        path: asset.path,
        blobId: asset.blobId,
      })),
    readme: submission.readme,
    styles: submission.ordering.styleOrder.map((path, order) => {
      const content = submission.styles[path];
      if (content === undefined) {
        throw new TypeError(`Submission ordering references missing style ${path}`);
      }
      return { path, content, order };
    }),
    openingPresets: submission.openingPresets,
    openingPresetOrder: submission.ordering.openingPresetOrder,
  };
}

export type ReviewDiffProjectionV1 = z.infer<typeof reviewDiffProjectionSchemaV1>;
export type ReviewDiffEntryProjectionV1 = z.infer<
  typeof reviewDiffEntryProjectionSchemaV1
>;
export type ReviewDiffAssetProjectionV1 = z.infer<
  typeof reviewDiffAssetProjectionSchemaV1
>;
