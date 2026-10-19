import { createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { OPENING_PRESETS_PER_PACKAGE, openingPresetContentSchema } from '@daoyuan/catalog/opening/contracts';
import { z } from 'zod';

import {
  assetIdSchema,
  assetPathSchemaV1,
  dlcPackageSchemaV1,
  draftStylePathSchemaV1,
  entryIdSchema,
  labelSchema,
  modPackageSchemaV1,
  normalizedTextSchema,
  packageIdentitySchemaV1,
  packageSummaryInputSchema,
  packageVersionSchema,
  publisherIdSchema,
  reviewFeedbackSchemaV1,
  semverRangeSchema,
  validationFindingSchemaV1,
  workshopPackageTagsSchema,
} from '@/modules/content/domain';
import { reviewDiffSummarySchemaV1 } from '@/modules/content-diff/domain';
import { workshopRoleSchema } from '@/modules/identity/domain';
import {
  releasePublicationIdSchema,
  releasePublicationStatusSchema,
} from '@/modules/publication/domain/release-publication';
import {
  ResolverVersion,
} from '@/modules/resolution/domain';
import {
  submissionContentDataSchemaV1,
  validationFindingSummarySchemaV1,
} from '@/modules/validation/domain';

import { reviewDiffDataTransportSchemaV1 } from './bounded-diff';
import {
  MAX_REVIEW_FEEDBACK_ITEMS,
  MAX_REVIEW_NOTE_CHARS,
  MAX_REVIEW_QUEUE_PAGE_SIZE,
  MAX_REVIEW_REASON_CHARS,
  reviewQueueCursorSchemaV1,
  reviewDecisionActionSchemaV1,
  reviewSubmissionIdSchema,
  reviewValidationStaleReasonSchemaV1,
  WorkshopReviewProtocolSchemaVersion,
} from './contracts';

export const WORKSHOP_REVIEW_BROWSER_RESPONSE_MAX_BYTES = 3_500_000;
export const WORKSHOP_REVIEW_SECTION_PAGE_SIZE = 100;
export const WORKSHOP_REVIEW_LOCATOR_OPTION_MAX_ITEMS = 512;
export const WORKSHOP_REVIEW_README_PREVIEW_MAX_BYTES = 32 * 1_024;
export const WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES = 32 * 1_024;

const utf8Encoder = new TextEncoder();
const boundedReviewSourcePreviewSchemaV1 = z.string()
  .max(WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES)
  .refine(
    (value) => utf8Encoder.encode(value).byteLength
      <= WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES,
    'Review source preview exceeds its UTF-8 byte limit',
  );
const boundedReviewMarkdownPreviewSchemaV1 = normalizedTextSchema
  .max(WORKSHOP_REVIEW_README_PREVIEW_MAX_BYTES)
  .refine(
    (value) => utf8Encoder.encode(value).byteLength
      <= WORKSHOP_REVIEW_README_PREVIEW_MAX_BYTES,
    'Review README preview exceeds its UTF-8 byte limit',
  );

function validateReviewPreviewLength(
  preview: string | null,
  sourceByteLength: number,
  truncated: boolean,
  context: z.RefinementCtx,
) {
  if (preview === null) {
    if (sourceByteLength !== 0 || truncated) {
      context.addIssue({
        code: 'custom',
        path: ['preview'],
        message: 'A missing review preview must describe an empty source',
      });
    }
    return;
  }

  const previewByteLength = utf8Encoder.encode(preview).byteLength;
  if (sourceByteLength < previewByteLength) {
    context.addIssue({
      code: 'custom',
      path: ['sourceByteLength'],
      message: 'Review source length cannot be smaller than its preview',
    });
  }
  if (truncated !== (sourceByteLength > previewByteLength)) {
    context.addIssue({
      code: 'custom',
      path: ['truncated'],
      message: 'Review preview truncation must match its UTF-8 source length',
    });
  }
}

const reviewPackageIdSchemaV1 = z.union([
  dlcPackageSchemaV1.shape.id,
  modPackageSchemaV1.shape.id,
]);

/**
 * Browser-safe Review transport. Internal profile identifiers remain available
 * to persistence and audit code, but must be projected away before an RSC or
 * HTTP response crosses into a browser process.
 */
export const reviewSubmissionOwnerTransportSchemaV1 = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('official') }),
  z.object({
    kind: z.literal('community'),
    publisherId: publisherIdSchema,
  }),
]);

export const reviewQueueItemTransportSchemaV1 = z.object({
  submissionId: reviewSubmissionIdSchema,
  packageId: reviewPackageIdSchemaV1,
  version: packageVersionSchema,
  packageType: z.enum(['dlc', 'mod']),
  displayName: labelSchema,
  owner: reviewSubmissionOwnerTransportSchemaV1,
  submittedAt: z.iso.datetime({ offset: true }),
}).superRefine(({ packageId, packageType, owner }, context) => {
  if (!packageId.startsWith(`${packageType}:`)) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Queue package type must match its immutable package ID',
    });
  }
  if (
    (packageType === 'dlc' && owner.kind !== 'official')
    || (packageType === 'mod' && owner.kind !== 'community')
  ) {
    context.addIssue({
      code: 'custom',
      path: ['owner'],
      message: 'Review owner visibility must match the immutable package type',
    });
  }
});

export const reviewQueueTransportSchemaV1 = z.object({
  allowedPackageTypes: z.array(z.enum(['mod', 'dlc']))
    .min(1)
    .max(2)
    .superRefine((types, context) => {
      if (
        new Set(types).size !== types.length
        || types.some((type, index) => (
          ({ mod: 0, dlc: 1 })[type] < ({ mod: 0, dlc: 1 })[types[index - 1]!]
        ))
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Allowed review package types must be unique and canonical',
        });
      }
    }),
  items: z.array(reviewQueueItemTransportSchemaV1)
    .max(MAX_REVIEW_QUEUE_PAGE_SIZE),
  nextCursor: reviewQueueCursorSchemaV1.nullable(),
});

export const reviewQueueTransportResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  reviewQueueTransportSchemaV1,
);

const reviewerTransportSchemaV1 = z.discriminatedUnion('role', [
  z.object({
    role: z.literal(workshopRoleSchema.enum.moderator),
    label: z.literal('审核员'),
  }),
  z.object({
    role: z.literal(workshopRoleSchema.enum.admin),
    label: z.literal('管理员'),
  }),
]);

const reviewDecisionTransportIdentityShapeV1 = {
  reviewer: reviewerTransportSchemaV1,
  decidedAt: z.iso.datetime({ offset: true }),
} as const;

export const reviewDecisionTransportSchemaV1 = z.discriminatedUnion('outcome', [
  z.object({
    ...reviewDecisionTransportIdentityShapeV1,
    outcome: z.literal('approved'),
    note: normalizedTextSchema.max(MAX_REVIEW_NOTE_CHARS).nullable(),
    releasePublication: z.object({
      releasePublicationId: releasePublicationIdSchema,
      status: releasePublicationStatusSchema,
    }),
  }),
  z.object({
    ...reviewDecisionTransportIdentityShapeV1,
    outcome: z.literal('rejected'),
    reason: labelSchema.max(MAX_REVIEW_REASON_CHARS),
    feedbackCount: z.number().int().nonnegative().max(MAX_REVIEW_FEEDBACK_ITEMS),
  }),
]);

export const reviewDecisionTransportResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  reviewDecisionTransportSchemaV1,
);

/** Display labels belong to i18n; shipped v1 labels remain readable. */
const reviewerTransportSchemaV2 = z.object({
  role: z.enum([workshopRoleSchema.enum.moderator, workshopRoleSchema.enum.admin]),
});
export const reviewDecisionTransportSchemaV2 = z.discriminatedUnion('outcome', [
  reviewDecisionTransportSchemaV1.options[0].extend({ reviewer: reviewerTransportSchemaV2 }),
  reviewDecisionTransportSchemaV1.options[1].extend({ reviewer: reviewerTransportSchemaV2 }),
]);
export const reviewDecisionTransportResponseSchemaV2 = createEnvelopeSchema(2, reviewDecisionTransportSchemaV2);
export const reviewDecisionTransportCodec = createVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: reviewDecisionTransportSchemaV2,
  persistedSchema: z.union([reviewDecisionTransportResponseSchemaV1, reviewDecisionTransportResponseSchemaV2]),
  migrate: (response) => normalizeReviewDecision(response.data),
});
export type ReviewDecisionTransportV2 = z.infer<typeof reviewDecisionTransportSchemaV2>;

function normalizeReviewDecision(decision: z.infer<typeof reviewDecisionTransportSchemaV1> | ReviewDecisionTransportV2): ReviewDecisionTransportV2 {
  return {
    ...decision,
    reviewer: { role: decision.reviewer.role },
  };
}

/**
 * A reviewer can open every frozen image through the authorized preview route,
 * but the browser never needs the backing Blob, release, or private-object
 * identity. Keep this preview descriptor deliberately smaller than the
 * immutable submission source used by validation and publication.
 */
export const reviewSubmissionAssetPreviewTransportSchemaV1 = z.object({
  origin: z.enum(['draft_private', 'inherited_release']),
  mimeType: z.literal('image/webp'),
  width: z.number().int().positive().safe(),
  height: z.number().int().positive().safe(),
  byteLength: z.number().int().positive().safe(),
});

export const reviewSubmissionAssetTransportSchemaV1 = z.object({
  label: labelSchema,
  path: assetPathSchemaV1,
  preview: reviewSubmissionAssetPreviewTransportSchemaV1,
});

export const reviewResolutionSummaryTransportSchemaV1 = z.object({
  resolverVersion: z.literal(ResolverVersion),
  resolvable: z.boolean(),
  compatibleCoreVersions: z.array(packageVersionSchema),
  attemptCount: z.number().int().positive().safe(),
  failedAttemptCount: z.number().int().nonnegative().safe(),
});

export const reviewValidationEvidenceTransportSchemaV1 = z.object({
  isStale: z.boolean(),
  staleReasons: z.array(reviewValidationStaleReasonSchemaV1).max(2),
}).superRefine((evidence, context) => {
  if (
    evidence.isStale !== (evidence.staleReasons.length > 0)
    || new Set(evidence.staleReasons).size !== evidence.staleReasons.length
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Validation evidence staleness must match unique stable reasons',
    });
  }
});

export const reviewSubmissionMutationTokenSchemaV1 = z.string()
  .regex(/^review_cas_v1_[A-Za-z0-9_-]{43}$/u);

const reviewLocatorOptionSchemaV1 = z.object({
  id: labelSchema,
  label: labelSchema,
});

export const reviewLocatorOptionsTransportSchemaV1 = z.object({
  entries: z.array(reviewLocatorOptionSchemaV1)
    .max(WORKSHOP_REVIEW_LOCATOR_OPTION_MAX_ITEMS),
  assets: z.array(reviewLocatorOptionSchemaV1)
    .max(WORKSHOP_REVIEW_LOCATOR_OPTION_MAX_ITEMS),
  styles: z.array(draftStylePathSchemaV1)
    .max(WORKSHOP_REVIEW_LOCATOR_OPTION_MAX_ITEMS),
  relations: z.object({
    dependency: z.array(reviewLocatorOptionSchemaV1)
      .max(WORKSHOP_REVIEW_LOCATOR_OPTION_MAX_ITEMS),
    conflict: z.array(reviewLocatorOptionSchemaV1)
      .max(WORKSHOP_REVIEW_LOCATOR_OPTION_MAX_ITEMS),
  }),
  truncated: z.boolean(),
});

export const reviewSubmissionContentSummaryTransportSchemaV1 = z.object({
  dependencyCount: z.number().int().positive().safe(),
  conflictCount: z.number().int().nonnegative().safe(),
  entryCount: z.number().int().positive().safe(),
  styleCount: z.number().int().nonnegative().safe(),
  assetCount: z.number().int().nonnegative().safe(),
  hasReadme: z.boolean(),
});

export const reviewValidationSummaryTransportSchemaV1 = z.object({
  rulesetVersion: labelSchema,
  summary: validationFindingSummarySchemaV1,
  findingCount: z.number().int().nonnegative().safe(),
  evidence: reviewValidationEvidenceTransportSchemaV1,
});

export const reviewDiffMetadataTransportSchemaV1 = z.object({
  isInitialRelease: z.boolean(),
  baselinePackage: packageIdentitySchemaV1.nullable(),
  currentPackage: packageIdentitySchemaV1,
  summary: reviewDiffSummarySchemaV1,
});

export const reviewDiffDataTransportResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  reviewDiffDataTransportSchemaV1,
);

export const reviewSubmissionDetailTransportSchemaV1 = z.object({
  submission: reviewQueueItemTransportSchemaV1,
  mutationToken: reviewSubmissionMutationTokenSchemaV1,
  contentSummary: reviewSubmissionContentSummaryTransportSchemaV1,
  locatorOptions: reviewLocatorOptionsTransportSchemaV1,
  validation: reviewValidationSummaryTransportSchemaV1,
  decision: reviewDecisionTransportSchemaV1.nullable(),
  diff: reviewDiffMetadataTransportSchemaV1,
  resolution: reviewResolutionSummaryTransportSchemaV1,
});

export const reviewSubmissionDetailTransportResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  reviewSubmissionDetailTransportSchemaV1,
);

export const reviewSubmissionContentSummaryTransportSchemaV2 = reviewSubmissionContentSummaryTransportSchemaV1.extend({
  dependencyCount: z.number().int().nonnegative().safe(),
  entryCount: z.number().int().nonnegative().safe(),
  openingPresetCount: z.number().int().nonnegative().max(OPENING_PRESETS_PER_PACKAGE),
});
export const reviewRelationTransportSchemaV1 = z.object({
  relation: z.enum(['dependency', 'conflict']),
  targetId: labelSchema,
  range: semverRangeSchema,
});

export const reviewRelationsSummaryTransportSchemaV1 = z.object({
  dependencies: z.array(reviewRelationTransportSchemaV1).default([]),
  conflicts: z.array(reviewRelationTransportSchemaV1).default([]),
});

export const reviewDecisionTransportCommandSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  z.intersection(
    z.object({
      mutationToken: reviewSubmissionMutationTokenSchemaV1,
    }),
    reviewDecisionActionSchemaV1,
  ),
);

export const reviewDecisionRequestCommandSchemaV1 = z.intersection(
  z.object({
    submissionId: reviewSubmissionIdSchema,
    mutationToken: reviewSubmissionMutationTokenSchemaV1,
  }),
  reviewDecisionActionSchemaV1,
);

const reviewPaginationShapeV1 = {
  total: z.number().int().nonnegative().safe(),
  nextOffset: z.number().int().nonnegative().safe().nullable(),
} as const;

export const reviewEntrySummaryTransportSchemaV1 = z.object({
  entryId: entryIdSchema,
  type: z.enum(['worldbook', 'character', 'regex']),
  label: labelSchema,
  position: z.number().int().nonnegative().safe(),
  enabled: z.boolean().default(true),
  excludeRecursion: z.boolean().nullable().default(null),
  preventRecursion: z.boolean().nullable().default(null),
  recursionWarning: z.boolean().default(false),
});

export type ReviewEntrySummaryTransportV1 = z.infer<
  typeof reviewEntrySummaryTransportSchemaV1
>;
export type ReviewRelationTransportV1 = z.infer<
  typeof reviewRelationTransportSchemaV1
>;
export type ReviewRelationsSummaryTransportV1 = z.infer<
  typeof reviewRelationsSummaryTransportSchemaV1
>;

const reviewStyleSummaryTransportSchemaV1 = z.object({
  path: draftStylePathSchemaV1,
  position: z.number().int().nonnegative().safe(),
});

const reviewAssetSummaryTransportSchemaV1 = z.object({
  assetId: assetIdSchema,
  asset: reviewSubmissionAssetTransportSchemaV1,
});

export const reviewSubmissionSectionQuerySchemaV1 = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('package') }),
  z.object({
    kind: z.enum(['relations', 'entries', 'styles', 'assets', 'validation', 'feedback']),
    offset: z.number().int().nonnegative().safe().default(0),
  }),
  z.object({ kind: z.literal('entry'), entryId: entryIdSchema }),
  z.object({ kind: z.literal('readme') }),
  z.object({ kind: z.literal('style'), path: draftStylePathSchemaV1 }),
]);

const reviewEntrySectionTransportSchemaV1 = z.object({
  kind: z.literal('entry'),
  entryId: entryIdSchema,
  type: z.enum(['worldbook', 'character', 'regex']),
  preview: boundedReviewSourcePreviewSchemaV1,
  sourceByteLength: z.number().int().positive().safe(),
  truncated: z.boolean(),
}).superRefine(({ preview, sourceByteLength, truncated }, context) => {
  validateReviewPreviewLength(preview, sourceByteLength, truncated, context);
});

const reviewReadmeSectionTransportSchemaV1 = z.object({
  kind: z.literal('readme'),
  preview: boundedReviewMarkdownPreviewSchemaV1.nullable(),
  sourceByteLength: z.number().int().nonnegative().safe(),
  truncated: z.boolean(),
}).superRefine(({ preview, sourceByteLength, truncated }, context) => {
  validateReviewPreviewLength(preview, sourceByteLength, truncated, context);
});

const reviewStyleSectionTransportSchemaV1 = z.object({
  kind: z.literal('style'),
  path: draftStylePathSchemaV1,
  preview: boundedReviewSourcePreviewSchemaV1,
  sourceByteLength: z.number().int().nonnegative().safe(),
  truncated: z.boolean(),
}).superRefine(({ preview, sourceByteLength, truncated }, context) => {
  validateReviewPreviewLength(preview, sourceByteLength, truncated, context);
});

export const reviewSubmissionSectionTransportSchemaV1 = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('package'),
    package: packageIdentitySchemaV1,
    summary: submissionContentDataSchemaV1.shape.summary,
    tags: submissionContentDataSchemaV1.shape.tags,
  }),
  z.object({
    kind: z.literal('relations'),
    items: z.array(reviewRelationTransportSchemaV1)
      .max(WORKSHOP_REVIEW_SECTION_PAGE_SIZE),
    ...reviewPaginationShapeV1,
  }),
  z.object({
    kind: z.literal('entries'),
    items: z.array(reviewEntrySummaryTransportSchemaV1)
      .max(WORKSHOP_REVIEW_SECTION_PAGE_SIZE),
    ...reviewPaginationShapeV1,
  }),
  reviewEntrySectionTransportSchemaV1,
  reviewReadmeSectionTransportSchemaV1,
  z.object({
    kind: z.literal('styles'),
    items: z.array(reviewStyleSummaryTransportSchemaV1)
      .max(WORKSHOP_REVIEW_SECTION_PAGE_SIZE),
    ...reviewPaginationShapeV1,
  }),
  reviewStyleSectionTransportSchemaV1,
  z.object({
    kind: z.literal('assets'),
    items: z.array(reviewAssetSummaryTransportSchemaV1)
      .max(WORKSHOP_REVIEW_SECTION_PAGE_SIZE),
    ...reviewPaginationShapeV1,
  }),
  z.object({
    kind: z.literal('validation'),
    items: z.array(validationFindingSchemaV1)
      .max(WORKSHOP_REVIEW_SECTION_PAGE_SIZE),
    ...reviewPaginationShapeV1,
  }),
  z.object({
    kind: z.literal('feedback'),
    items: z.array(reviewFeedbackSchemaV1)
      .max(WORKSHOP_REVIEW_SECTION_PAGE_SIZE),
    ...reviewPaginationShapeV1,
  }),
]);

export const reviewSubmissionSectionTransportResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  reviewSubmissionSectionTransportSchemaV1,
);

export const reviewSubmissionSectionQuerySchemaV2 = z.discriminatedUnion('kind', [
  ...reviewSubmissionSectionQuerySchemaV1.options,
  z.object({ kind: z.literal('opening-presets'), offset: z.number().int().nonnegative().safe().default(0) }),
  z.object({ kind: z.literal('opening-preset'), entryId: entryIdSchema }),
]);
export const reviewSubmissionSectionTransportSchemaV2 = z.discriminatedUnion('kind', [
  ...reviewSubmissionSectionTransportSchemaV1.options,
  z.object({ kind: z.literal('opening-presets'), items: z.array(z.object({
    entryId: entryIdSchema, displayName: labelSchema, scope: z.enum(['complete', 'partial']), position: z.number().int().nonnegative(),
  })).max(OPENING_PRESETS_PER_PACKAGE), ...reviewPaginationShapeV1 }),
  z.object({ kind: z.literal('opening-preset'), entryId: entryIdSchema, preset: openingPresetContentSchema }),
]);
export const reviewSubmissionSectionTransportResponseSchemaV2 = createEnvelopeSchema(2, reviewSubmissionSectionTransportSchemaV2);
export const reviewSubmissionSectionTransportCodec = createVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: reviewSubmissionSectionTransportSchemaV2,
  persistedSchema: z.union([reviewSubmissionSectionTransportResponseSchemaV1, reviewSubmissionSectionTransportResponseSchemaV2]),
  migrate: (response) => response.data,
});
export type ReviewSubmissionSectionQueryV2 = z.infer<typeof reviewSubmissionSectionQuerySchemaV2>;
export type ReviewSubmissionSectionTransportV2 = z.infer<typeof reviewSubmissionSectionTransportSchemaV2>;

export const reviewSubmissionDetailTransportSchemaV2 = reviewSubmissionDetailTransportSchemaV1.extend({
  contentSummary: reviewSubmissionContentSummaryTransportSchemaV2,
  // Opt-in first pages reuse each shipped section contract and its existing limits.
  initialSections: z.array(reviewSubmissionSectionTransportSchemaV2).max(7)
    .refine((sections) => sections.every((section) => [
      'entries', 'assets', 'readme', 'styles', 'opening-presets', 'validation', 'feedback',
    ].includes(section.kind)), 'Only bounded first-page sections may be bundled')
    .optional(),
  summary: packageSummaryInputSchema.optional().default(''),
  tags: workshopPackageTagsSchema.optional().default([]),
  relations: reviewRelationsSummaryTransportSchemaV1.optional().default({
    dependencies: [],
    conflicts: [],
  }),
});
export const reviewSubmissionDetailTransportResponseSchemaV2 = createEnvelopeSchema(2, reviewSubmissionDetailTransportSchemaV2);
export const reviewSubmissionDetailTransportSchemaV3 = reviewSubmissionDetailTransportSchemaV2.extend({
  decision: reviewDecisionTransportSchemaV2.nullable(),
});
export const reviewSubmissionDetailTransportResponseSchemaV3 = createEnvelopeSchema(3, reviewSubmissionDetailTransportSchemaV3);
export const reviewSubmissionDetailTransportCodec = createVersionedEnvelopeCodec({
  schemaVersion: 3,
  dataSchema: reviewSubmissionDetailTransportSchemaV3,
  persistedSchema: z.union([
    reviewSubmissionDetailTransportResponseSchemaV1,
    reviewSubmissionDetailTransportResponseSchemaV2,
    reviewSubmissionDetailTransportResponseSchemaV3,
  ]),
  migrate: (response) => {
    const data = response.schemaVersion === 1
      ? {
          ...response.data,
          contentSummary: { ...response.data.contentSummary, openingPresetCount: 0 },
          summary: '',
          tags: [],
          relations: { dependencies: [], conflicts: [] },
        }
      : response.data;
    return {
      ...data,
      decision: data.decision === null ? null : normalizeReviewDecision(data.decision),
    };
  },
});
export type ReviewSubmissionDetailTransportV2 = z.infer<typeof reviewSubmissionDetailTransportSchemaV2>;
export type ReviewSubmissionDetailTransportV3 = z.infer<typeof reviewSubmissionDetailTransportSchemaV3>;

export const reviewSubmissionEntryRawTransportSchemaV1 = z.object({
  entryId: entryIdSchema,
  type: z.enum(['worldbook', 'character', 'regex']),
  content: z.json(),
});

export const reviewSubmissionEntryRawTransportResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  reviewSubmissionEntryRawTransportSchemaV1,
);

export type ReviewSubmissionEntryRawTransportV1 = z.infer<
  typeof reviewSubmissionEntryRawTransportSchemaV1
>;

export const authorRejectionRevisionCasTokenSchemaV1 = z.string()
  .regex(/^rejection_cas_v1_[A-Za-z0-9_-]{43}$/u);

export const authorSubmissionRejectionTransportSchemaV1 = z.object({
  revisionCasToken: authorRejectionRevisionCasTokenSchemaV1,
});

export const authorSubmissionRejectionTransportResponseSchemaV1 =
  createEnvelopeSchema(
    WorkshopReviewProtocolSchemaVersion,
    authorSubmissionRejectionTransportSchemaV1,
  );

export const createAuthorRejectedRevisionCommandSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  z.object({
    revisionCasToken: authorRejectionRevisionCasTokenSchemaV1,
  }),
);

export const createAuthorRejectedRevisionRequestCommandSchemaV1 = z.object({
  submissionId: reviewSubmissionIdSchema,
  revisionCasToken: authorRejectionRevisionCasTokenSchemaV1,
});

export const authorRejectedRevisionTransportSchemaV1 = z.object({
  draftId: z.uuidv7(),
});

export const authorRejectedRevisionTransportResponseSchemaV1 =
  createEnvelopeSchema(
    WorkshopReviewProtocolSchemaVersion,
    authorRejectedRevisionTransportSchemaV1,
  );

export type ReviewSubmissionOwnerTransportV1 = z.infer<
  typeof reviewSubmissionOwnerTransportSchemaV1
>;
export type ReviewQueueItemTransportV1 = z.infer<
  typeof reviewQueueItemTransportSchemaV1
>;
export type ReviewQueueTransportV1 = z.infer<
  typeof reviewQueueTransportSchemaV1
>;
export type ReviewDecisionTransportV1 = z.infer<
  typeof reviewDecisionTransportSchemaV1
>;
export type ReviewSubmissionContentTransportDataV1 = Omit<
  z.infer<typeof submissionContentDataSchemaV1>,
  'assets'
> & Readonly<{
  assets: Readonly<Record<
    string,
    z.infer<typeof reviewSubmissionAssetTransportSchemaV1>
  >>;
}>;
export type ReviewSubmissionDetailTransportV1 = z.infer<
  typeof reviewSubmissionDetailTransportSchemaV1
>;
export type ReviewResolutionSummaryTransportV1 = z.infer<
  typeof reviewResolutionSummaryTransportSchemaV1
>;
export type ReviewValidationEvidenceTransportV1 = z.infer<
  typeof reviewValidationEvidenceTransportSchemaV1
>;
export type ReviewDiffMetadataTransportV1 = z.infer<
  typeof reviewDiffMetadataTransportSchemaV1
>;
export type ReviewSubmissionSectionQueryV1 = z.infer<
  typeof reviewSubmissionSectionQuerySchemaV1
>;
export type ReviewSubmissionSectionTransportV1 = z.infer<
  typeof reviewSubmissionSectionTransportSchemaV1
>;
export type ReviewDecisionTransportCommandV1 = z.infer<
  typeof reviewDecisionTransportCommandSchemaV1
>;
export type ReviewDecisionRequestCommandV1 = z.infer<
  typeof reviewDecisionRequestCommandSchemaV1
>;
export type AuthorSubmissionRejectionTransportV1 = z.infer<
  typeof authorSubmissionRejectionTransportSchemaV1
>;
export type CreateAuthorRejectedRevisionCommandV1 = z.infer<
  typeof createAuthorRejectedRevisionCommandSchemaV1
>;
export type CreateAuthorRejectedRevisionRequestCommandV1 = z.infer<
  typeof createAuthorRejectedRevisionRequestCommandSchemaV1
>;
export type AuthorRejectedRevisionTransportV1 = z.infer<
  typeof authorRejectedRevisionTransportSchemaV1
>;
