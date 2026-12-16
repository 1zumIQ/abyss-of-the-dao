import 'server-only';

import { z } from 'zod';
import { openingPresetContentMapSchema } from '@daoyuan/domain/opening/contracts';
import { compareUtf16CodeUnits, normalizedTextSchema } from '@daoyuan/schema/text';

import {
  assetIdSchema,
  assetPathSchemaV1,
  blobIdSchema,
  entryIdSchema,
} from '@daoyuan/domain/mod-content/primitives';
import {
  dlcPackageSchemaV1,
  modPackageSchemaV1,
  semverRangeSchema,
} from '@daoyuan/domain/mod-content/manifest';
import { draftStylePathSchemaV1 } from '@daoyuan/domain/mod-content/draft';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryKindSchemaAt,
  workshopEntryOrderGroupSchemaAt,
} from '@daoyuan/domain/entry-content';
import {
  isWorkshopReplacementEntry,
  workshopEntryOrderGroup,
  workshopReleaseInventoryEntryIds,
  workshopReplacementEntries,
} from '@daoyuan/domain/entry-content/facts';
import {
  isWorkshopEntryResourceReference,
  workshopEntryResourceDiffContent,
  type WorkshopEntryResourceReference,
} from '@daoyuan/domain/entry-content/resource';
import {
  submissionContentDataSchema,
  type StoredSubmissionContentData,
} from '@daoyuan/domain/submission/content';

const reviewDiffRelationProjectionSchemaV1 = z.strictObject({
  relationId: z.string().min(1),
  relation: z.enum(['dependency', 'conflict']),
  targetId: workshopNormalizedLabelSchema,
  range: semverRangeSchema,
});

const reviewDiffEntryProjectionSchemaV1 = z.strictObject({
  entryId: entryIdSchema,
  type: workshopEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  /**
   * Absent for an addition. A replacement compares by its target and ordered
   * patch, which `content` then holds as `{ target, patch }`.
   */
  operation: z.literal('replace').optional(),
  content: z.json(),
  orderGroup: workshopEntryOrderGroupSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  order: z.number().int().nonnegative().safe(),
});

const reviewDiffAssetProjectionSchemaV1 = z.strictObject({
  assetId: assetIdSchema,
  label: workshopNormalizedLabelSchema,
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
      summary: workshopNormalizedLabelSchema,
      tags: submissionContentDataSchema.shape.tags,
    }),
    z.strictObject({
      ...modPackageSchemaV1.shape,
      summary: workshopNormalizedLabelSchema,
      tags: submissionContentDataSchema.shape.tags,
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
  relations: Readonly<Record<string, string>>,
  relation: 'dependency' | 'conflict',
) {
  return Object.entries(relations)
    .sort(([left], [right]) => compareUtf16CodeUnits(left, right))
    .map(([targetId, range]) => ({
      relationId: `${relation}:${targetId}`,
      relation,
      targetId,
      range,
    }));
}

/** Structural content shared by immutable submissions and authoring Drafts. */
export type ReviewDiffContentSource = Readonly<{
  dependencies: Readonly<Record<string, string>>;
  conflicts: Readonly<Record<string, string>>;
  entries: Readonly<Record<string, Readonly<{
    type: ReviewDiffEntryProjectionV1['type'];
    operation?: 'add';
    content: ReviewDiffEntryProjectionV1['content'];
  }> | Readonly<{
    type: ReviewDiffEntryProjectionV1['type'];
    operation: 'replace';
    target: Readonly<{ packageId: string; entryId: string }>;
    patch: readonly ReviewDiffEntryProjectionV1['content'][];
  }> | (WorkshopEntryResourceReference & Readonly<{ operation?: 'add' }>)>>;
  assets: Readonly<Record<string, Readonly<{ label: string; path: string; blobId: string }>>>;
  readme: string | null;
  styles: Readonly<Record<string, string>>;
  openingPresets: ReviewDiffProjectionV1['openingPresets'];
  ordering: Readonly<{
    worldbookOrder: readonly string[];
    regexOrder: readonly string[];
    scriptOrder: readonly string[];
    styleOrder: readonly string[];
    openingPresetOrder: readonly string[];
  }>;
}>;

/**
 * Projects every content collection except package identity into the
 * identity-stable diff order. Ordering that references missing content throws.
 */
export function projectContentForReviewDiff(
  content: ReviewDiffContentSource,
): Omit<ReviewDiffProjectionV1, 'package'> {
  return {
    relations: [
      ...projectRelations(content.dependencies, 'dependency'),
      ...projectRelations(content.conflicts, 'conflict'),
    ],
    // Additions keep their signed inventory order. Replacements have no
    // ordering slot and follow by binary entry ID, the order that breaks ties
    // between the patches of one package.
    entries: [
      ...workshopReleaseInventoryEntryIds(content.ordering),
      ...workshopReplacementEntries(content.entries).map(([entryId]) => entryId),
    ].map((entryId, order) => {
      const entry = content.entries[entryId];
      if (!entry) {
        throw new TypeError(`Content ordering references missing entry ${entryId}`);
      }
      if (isWorkshopReplacementEntry(entry)) {
        return {
          entryId,
          type: entry.type,
          operation: 'replace' as const,
          content: { target: { ...entry.target }, patch: [...entry.patch] },
          orderGroup: workshopEntryOrderGroup(entry.type),
          order,
        };
      }
      return {
        entryId,
        type: entry.type,
        // A Regex/script reference compares by its metadata and resource
        // identity, so a replacement shows without reading either resource.
        content: isWorkshopEntryResourceReference(entry)
          ? workshopEntryResourceDiffContent(entry as WorkshopEntryResourceReference)
          : (entry as Readonly<{ content: ReviewDiffEntryProjectionV1['content'] }>).content,
        orderGroup: workshopEntryOrderGroup(entry.type),
        order,
      };
    }),
    assets: Object.entries(content.assets)
      .sort(([left], [right]) => compareUtf16CodeUnits(left, right))
      .map(([assetId, asset]) => ({
        assetId,
        label: asset.label,
        path: asset.path,
        blobId: asset.blobId,
      })),
    readme: content.readme,
    styles: content.ordering.styleOrder.map((path, order) => {
      const style = content.styles[path];
      if (style === undefined) {
        throw new TypeError(`Content ordering references missing style ${path}`);
      }
      return { path, content: style, order };
    }),
    openingPresets: content.openingPresets,
    openingPresetOrder: [...content.ordering.openingPresetOrder],
  };
}

/**
 * Builds a read-only, identity-stable projection shared by author and reviewer
 * diff views. The owner has already decoded submission content; this pure
 * projection sorts newly created collections and never changes source data.
 */
export function projectSubmissionForReviewDiff(
  submission: StoredSubmissionContentData,
): ReviewDiffProjectionV1 {
  return {
    package: {
      ...submission.package,
      summary: submission.summary,
      tags: submission.tags,
    },
    ...projectContentForReviewDiff(submission),
  };
}

export type ReviewDiffProjectionV1 = z.infer<typeof reviewDiffProjectionSchemaV1>;
export type ReviewDiffEntryProjectionV1 = z.infer<
  typeof reviewDiffEntryProjectionSchemaV1
>;
export type ReviewDiffAssetProjectionV1 = z.infer<
  typeof reviewDiffAssetProjectionSchemaV1
>;
