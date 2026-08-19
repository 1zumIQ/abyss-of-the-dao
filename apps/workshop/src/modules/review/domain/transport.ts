import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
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
  packageVersionSchema,
  publisherIdSchema,
  reviewFeedbackSchemaV1,
  semverRangeSchema,
  validationFindingSchemaV1,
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
  reviewClaimIdSchema,
  reviewQueueCursorSchemaV1,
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

export const reviewClaimReleaseTokenSchemaV1 = z.object({
  claimId: reviewClaimIdSchema,
  claimGeneration: z.number().int().positive().safe(),
});

export const reviewClaimTransportSchemaV1 = z.object({
  claimed: z.boolean(),
  expiresAt: z.iso.datetime({ offset: true }).nullable(),
  ownedByViewer: z.boolean(),
  releaseToken: reviewClaimReleaseTokenSchemaV1.nullable(),
}).superRefine((claim, context) => {
  const valid = claim.claimed
    ? claim.expiresAt !== null
      && (claim.ownedByViewer === (claim.releaseToken !== null))
    : claim.expiresAt === null
      && !claim.ownedByViewer
      && claim.releaseToken === null;
  if (!valid) {
    context.addIssue({
      code: 'custom',
      message: 'Review claim visibility must match its active viewer-owned state',
    });
  }
});

export const reviewQueueItemTransportSchemaV1 = z.object({
  submissionId: reviewSubmissionIdSchema,
  packageId: reviewPackageIdSchemaV1,
  version: packageVersionSchema,
  packageType: z.enum(['dlc', 'mod']),
  displayName: labelSchema,
  owner: reviewSubmissionOwnerTransportSchemaV1,
  submittedAt: z.iso.datetime({ offset: true }),
  advisoryClaim: reviewClaimTransportSchemaV1,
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

export const reviewDiffMetadataTransportResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  reviewDiffMetadataTransportSchemaV1,
);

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

export const reviewClaimTransportResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  z.object({
    submissionId: reviewSubmissionIdSchema,
    advisoryClaim: reviewClaimTransportSchemaV1,
  }),
);

export const acquireReviewClaimTransportCommandSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  z.object({
    submissionId: reviewSubmissionIdSchema,
    mutationToken: reviewSubmissionMutationTokenSchemaV1,
  }),
);

export const approveSubmissionTransportCommandSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  z.object({
    submissionId: reviewSubmissionIdSchema,
    mutationToken: reviewSubmissionMutationTokenSchemaV1,
    note: normalizedTextSchema.max(MAX_REVIEW_NOTE_CHARS).nullable(),
  }),
);

export const rejectSubmissionTransportCommandSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  z.object({
    submissionId: reviewSubmissionIdSchema,
    mutationToken: reviewSubmissionMutationTokenSchemaV1,
    reason: labelSchema.max(MAX_REVIEW_REASON_CHARS),
    feedback: z.array(reviewFeedbackSchemaV1.omit({
      source: true,
      feedbackId: true,
      code: true,
    })).max(MAX_REVIEW_FEEDBACK_ITEMS),
  }),
);

export const reviewDecisionTransportCommandSchemaV1 = z.union([
  approveSubmissionTransportCommandSchemaV1,
  rejectSubmissionTransportCommandSchemaV1,
]);

const reviewPaginationShapeV1 = {
  total: z.number().int().nonnegative().safe(),
  nextOffset: z.number().int().nonnegative().safe().nullable(),
} as const;

const reviewRelationTransportSchemaV1 = z.object({
  relation: z.enum(['dependency', 'conflict']),
  targetId: labelSchema,
  range: semverRangeSchema,
});

const reviewEntrySummaryTransportSchemaV1 = z.object({
  entryId: entryIdSchema,
  type: z.enum(['worldbook', 'character', 'regex']),
  label: labelSchema,
  position: z.number().int().nonnegative().safe(),
});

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
    submissionId: reviewSubmissionIdSchema,
    revisionCasToken: authorRejectionRevisionCasTokenSchemaV1,
  }),
);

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
export type ReviewClaimReleaseTokenV1 = z.infer<
  typeof reviewClaimReleaseTokenSchemaV1
>;
export type ReviewClaimTransportV1 = z.infer<
  typeof reviewClaimTransportSchemaV1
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
export type AcquireReviewClaimTransportCommandV1 = z.infer<
  typeof acquireReviewClaimTransportCommandSchemaV1
>;
export type ReviewDecisionTransportCommandV1 = z.infer<
  typeof reviewDecisionTransportCommandSchemaV1
>;
export type AuthorSubmissionRejectionTransportV1 = z.infer<
  typeof authorSubmissionRejectionTransportSchemaV1
>;
export type CreateAuthorRejectedRevisionCommandV1 = z.infer<
  typeof createAuthorRejectedRevisionCommandSchemaV1
>;
export type AuthorRejectedRevisionTransportV1 = z.infer<
  typeof authorRejectedRevisionTransportSchemaV1
>;
