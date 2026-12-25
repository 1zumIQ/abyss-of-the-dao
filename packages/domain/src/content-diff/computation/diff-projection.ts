import { projectedAssetSchemaV1, projectedEntrySchemaV1 } from '@daoyuan/domain/content-diff';
import { workshopReplacementDocument } from '@daoyuan/domain/entry-patch';
import 'server-only';

import * as z from 'zod';
import { openingPresetContentMapSchema } from '@daoyuan/domain/opening/contracts';
import { compareUtf16CodeUnits, normalizedTextSchema } from '@daoyuan/schema/text';

import {
  entryIdSchema,
  stylePathSchemaV1,
  workshopRelationKindSchema,
  type WorkshopRelationKind,
} from '@daoyuan/domain/mod-content/primitives';
import { dlcPackageSchemaV1, modPackageSchemaV1 } from '@daoyuan/domain/mod-content/manifest';
import { semverRangeSchema } from '@daoyuan/domain/mod-content/semver-policy';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  type WorkshopReleasedReplacementEntry,
  workshopEntryOrderGroupSchemaAt,
} from '@daoyuan/domain/entry-content';
import {
  isWorkshopReplacementEntry,
  workshopEntryOrderGroup,
  workshopReviewEntryIds,
} from '@daoyuan/domain/entry-content/facts';
import {
  isWorkshopEntryResourceReference,
  type PatchReference,
  type StoredResourceReference,
} from '@daoyuan/domain/entry-content/resource';
import {
  submissionContentDataSchema,
  type StoredSubmissionContentData,
} from '@daoyuan/domain/submission/content';
import { reviewEntryContent } from './entry-content';

const reviewDiffRelationProjectionSchemaV1 = z.strictObject({
  relationId: z.string().min(1),
  relation: workshopRelationKindSchema,
  targetId: workshopNormalizedLabelSchema,
  range: semverRangeSchema,
});

/** The entry a change shows, with the order it is compared by. */
const reviewDiffEntryProjectionSchemaV1 = projectedEntrySchemaV1.extend({
  orderGroup: workshopEntryOrderGroupSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  order: z.number().int().nonnegative().safe(),
});

const reviewDiffStyleProjectionSchemaV1 = z.strictObject({
  path: stylePathSchemaV1,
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
  assets: z.array(projectedAssetSchemaV1),
  readme: normalizedTextSchema.nullable(),
  styles: z.array(reviewDiffStyleProjectionSchemaV1),
  openingPresets: openingPresetContentMapSchema.default({}),
  openingPresetOrder: z.array(entryIdSchema).default([]),
});

function projectRelations(
  relations: Readonly<Record<string, string>>,
  relation: WorkshopRelationKind,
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

export function reviewReplacementContent(entry: WorkshopReleasedReplacementEntry | PatchReference) {
  return isWorkshopEntryResourceReference(entry)
    ? { target: entry.target, blobId: entry.source.blobId }
    : workshopReplacementDocument(entry);
}

/** Structural content shared by immutable submissions and authoring Drafts. */
export type ReviewDiffContentSource = Readonly<{
  dependencies: Readonly<Record<string, string>>;
  conflicts: Readonly<Record<string, string>>;
  entries: Readonly<Record<string, Readonly<{
    type: ReviewDiffEntryProjectionV1['type'];
    operation?: 'add';
    content: ReviewDiffEntryProjectionV1['content'];
  }> | WorkshopReleasedReplacementEntry | StoredResourceReference>>;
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
    entries: workshopReviewEntryIds(content).map((entryId, order) => {
      const entry = content.entries[entryId];
      if (!entry) {
        throw new TypeError(`Content ordering references missing entry ${entryId}`);
      }
      if (isWorkshopReplacementEntry(entry)) {
        return {
          entryId,
          type: entry.type,
          operation: 'replace' as const,
          content: reviewReplacementContent(entry),
          orderGroup: workshopEntryOrderGroup(entry.type),
          order,
        };
      }
      return {
        entryId,
        type: entry.type,
        // A Regex/script reference compares by its metadata and resource
        // identity, so a replacement shows without reading either resource.
        content: reviewEntryContent(entry) as ReviewDiffEntryProjectionV1['content'],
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
