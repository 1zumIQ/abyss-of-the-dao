import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { OPENING_PRESETS_PER_PACKAGE, openingPresetContentSchema } from '@daoyuan/domain/opening/contracts';
import { normalizedPrivateImageMetadataSchemaV1 } from '@daoyuan/domain/assets';
import { z } from 'zod';

import {
  assetIdSchema,
  assetPathSchemaV1,
  entryIdSchema,
  packageSummaryInputSchema,
  packageIdSchemaV1,
} from '@daoyuan/domain/mod-content/primitives';
import { draftStylePathSchemaV1 } from '@daoyuan/domain/mod-content/draft';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import {
  packageIdentitySchemaV1,
  packageTypeSchemaV1,
  packageVersionSchema,
  publisherIdSchema,
  semverRangeSchema,
} from '@daoyuan/domain/mod-content/manifest';
import { WORKSHOP_PACKAGE_TYPES, workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import {
  byWorkshopEntryContentVersion,
  workshopEntryKindSchemaAt,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import {
  reviewFeedbackSchemaV1,
} from './feedback';
import {
  validationFindingSchemaV1,
} from '@daoyuan/rules/findings';
import {
  workshopPackageTagsSchema,
} from '@daoyuan/domain/dymod/package-tags';
import {
  reviewDiffDataTransportSchemaV2,
  reviewDiffSummarySchemaV1,
} from '@daoyuan/domain/content-diff';
import {
  workshopPublisherReferenceSchemaV1,
  workshopRoleSchema,
} from '@daoyuan/workshop-governance/identity/domain';
import { MAX_README_PREVIEW_BYTES } from '@daoyuan/registry/domain/contracts';
import {
  MAX_REVIEW_PRESENCE_REVIEWERS,
  reviewPresenceReviewerTransportSchemaV1,
} from './presence';
import {
  releasePublicationIdSchema,
  releasePublicationStatusSchema,
} from '@daoyuan/publication/domain/release-publication';
import { ResolverVersion } from '@daoyuan/domain/resolution/contracts';
import {
  submissionContentDataSchemaV1,
} from '@daoyuan/domain/submission/content';
import {
  validationFindingSummarySchemaV1,
} from '@daoyuan/validation/domain';

import {
  MAX_REVIEW_FEEDBACK_ITEMS,
  MAX_REVIEW_NOTE_CHARS,
  MAX_REVIEW_QUEUE_PAGE_SIZE,
  MAX_REVIEW_REASON_CHARS,
  reviewQueueCursorSchemaV1,
  reviewQueueLaneCountsSchemaV1,
  reviewDecisionActionSchemaV1,
  reviewSubmissionIdSchema,
  reviewValidationStaleReasonSchemaV1,
  WorkshopReviewProtocolSchemaVersion,
} from './contracts';

export const WORKSHOP_REVIEW_SECTION_PAGE_SIZE = 100;
export const WORKSHOP_REVIEW_LOCATOR_OPTION_MAX_ITEMS = 512;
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
  .max(MAX_README_PREVIEW_BYTES)
  .refine(
    (value) => utf8Encoder.encode(value).byteLength
      <= MAX_README_PREVIEW_BYTES,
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

/**
 * Browser-safe Review transport. Internal profile identifiers remain available
 * to persistence and audit code, but must be projected away before an RSC or
 * HTTP response crosses into a browser process.
 */
const reviewSubmissionOwnerTransportSchemaV1 = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('official') }),
  z.object({
    kind: z.literal('community'),
    publisherId: publisherIdSchema,
  }),
]);

export const reviewQueueItemTransportSchemaV1 = z.object({
  submissionId: reviewSubmissionIdSchema,
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  packageType: packageTypeSchemaV1,
  displayName: workshopNormalizedLabelSchema,
  owner: reviewSubmissionOwnerTransportSchemaV1,
  submittedAt: z.iso.datetime({ offset: true }),
}).superRefine(({ packageId, packageType, owner }, context) => {
  if (workshopPackageTypeOf(packageId) !== packageType) {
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

/** The package types a viewer reviews, in canonical order; a reviewer has MOD only. */
export const reviewAllowedPackageTypesSchemaV1 = z.array(packageTypeSchemaV1)
  .min(1)
  .max(WORKSHOP_PACKAGE_TYPES.length)
  .superRefine((types, context) => {
    if (
      new Set(types).size !== types.length
      || types.some((type, index) => (
        index > 0
        && WORKSHOP_PACKAGE_TYPES.indexOf(type) < WORKSHOP_PACKAGE_TYPES.indexOf(types[index - 1]!)
      ))
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Allowed review package types must be unique and canonical',
      });
    }
  });

const reviewCountTransportSchema = z.number().int().nonnegative().safe();

/**
 * A waiting submission as the desk lists it: the submission, its publisher by name, whether it
 * is a new work or an update and from which version, its submission-time checks, and what it
 * carries. Per-row diff sizes are not here: they need the full content and its baseline.
 */
export const reviewQueueRowTransportSchemaV1 = z.object({
  submission: reviewQueueItemTransportSchemaV1,
  publisher: workshopPublisherReferenceSchemaV1.nullable(),
  baseVersion: packageVersionSchema.nullable(),
  checks: z.object({
    warningCount: reviewCountTransportSchema,
    infoCount: reviewCountTransportSchema,
    staleReasons: z.array(reviewValidationStaleReasonSchemaV1).max(2),
  }),
  contents: z.object({
    imageCount: reviewCountTransportSchema,
    scriptCount: reviewCountTransportSchema,
    regexCount: reviewCountTransportSchema,
  }),
  /** Who has the submission open, most recently seen first; a second decision fails. */
  reviewers: z.array(reviewPresenceReviewerTransportSchemaV1).max(MAX_REVIEW_PRESENCE_REVIEWERS),
}).superRefine(({ submission, publisher }, context) => {
  if ((submission.packageType === 'dlc') !== (publisher === null)) {
    context.addIssue({
      code: 'custom',
      path: ['publisher'],
      message: 'Official DLC has no publisher while a MOD names its own',
    });
  }
});

/**
 * The desk's Waiting tab: one oldest-first page of a lane with every lane's count. A
 * first-party page projection (schema evolution §2.1), changed in place; shipped bytes are
 * rejected and an open desk refreshes.
 */
export const reviewQueueTransportSchemaV1 = z.object({
  allowedPackageTypes: reviewAllowedPackageTypesSchemaV1,
  lanes: reviewQueueLaneCountsSchemaV1,
  items: z.array(reviewQueueRowTransportSchemaV1)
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

const reviewDecisionTransportSchemaV1 = z.discriminatedUnion('outcome', [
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
    reason: workshopNormalizedLabelSchema.max(MAX_REVIEW_REASON_CHARS),
    feedbackCount: z.number().int().nonnegative().max(MAX_REVIEW_FEEDBACK_ITEMS),
  }),
]);

const reviewDecisionTransportResponseSchemaV1 = createEnvelopeSchema(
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
  persistedSchema: z.discriminatedUnion('schemaVersion', [reviewDecisionTransportResponseSchemaV1, reviewDecisionTransportResponseSchemaV2]),
  migrate: (response) => normalizeReviewDecision(response.data),
});
export type ReviewDecisionTransportV2 = z.infer<typeof reviewDecisionTransportSchemaV2>;

function normalizeReviewDecision(decision: z.infer<typeof reviewDecisionTransportSchemaV1>): ReviewDecisionTransportV2 {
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
const reviewSubmissionAssetPreviewTransportSchemaV1 = z.object({
  origin: z.enum(['draft_private', 'inherited_release']),
  mimeType: normalizedPrivateImageMetadataSchemaV1.shape.mimeType,
  width: normalizedPrivateImageMetadataSchemaV1.shape.width,
  height: normalizedPrivateImageMetadataSchemaV1.shape.height,
  byteLength: normalizedPrivateImageMetadataSchemaV1.shape.byteLength,
});

const reviewSubmissionAssetTransportSchemaV1 = z.object({
  label: workshopNormalizedLabelSchema,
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

const reviewValidationEvidenceTransportSchemaV1 = z.object({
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

/**
 * Opaque token of the advisory analysis view a reviewer saw. Review only
 * bounds its shape; the participant bound to decisions interprets it.
 */
export const reviewAnalysisViewTokenSchemaV1 = z.string().min(1).max(256).regex(/^[A-Za-z0-9_-]+$/u);

const reviewLocatorOptionSchemaV1 = z.object({
  id: workshopNormalizedLabelSchema,
  label: workshopNormalizedLabelSchema,
});

const reviewLocatorOptionsTransportSchemaV1 = z.object({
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

const reviewSubmissionContentSummaryTransportSchemaV2 = z.object({
  dependencyCount: z.number().int().nonnegative().safe(),
  conflictCount: z.number().int().nonnegative().safe(),
  entryCount: z.number().int().nonnegative().safe(),
  openingPresetCount: z.number().int().nonnegative().max(OPENING_PRESETS_PER_PACKAGE),
  styleCount: z.number().int().nonnegative().safe(),
  assetCount: z.number().int().nonnegative().safe(),
  hasReadme: z.boolean(),
});

const reviewValidationSummaryTransportSchemaV1 = z.object({
  rulesetVersion: workshopNormalizedLabelSchema,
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

/** Current diff responses admit tagged script entries. */

export const reviewDiffDataTransportCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: reviewDiffDataTransportSchemaV2,
});
export const reviewDiffDataTransportResponseSchemaV2 = reviewDiffDataTransportCodec.currentSchema;

const reviewRelationTransportSchemaV1 = z.object({
  relation: z.enum(['dependency', 'conflict']),
  targetId: workshopNormalizedLabelSchema,
  range: semverRangeSchema,
});

const reviewRelationsSummaryTransportSchemaV1 = z.object({
  dependencies: z.array(reviewRelationTransportSchemaV1).default([]),
  conflicts: z.array(reviewRelationTransportSchemaV1).default([]),
});

// The analysis view token is an additive optional v1 field: pages that
// predate it omit it, and servers that predate it strip it.
export const reviewDecisionTransportCommandSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  z.intersection(
    z.object({
      mutationToken: reviewSubmissionMutationTokenSchemaV1,
      analysisViewToken: reviewAnalysisViewTokenSchemaV1.optional(),
    }),
    reviewDecisionActionSchemaV1,
  ),
);

export const reviewDecisionRequestCommandSchemaV1 = z.intersection(
  z.object({
    submissionId: reviewSubmissionIdSchema,
    mutationToken: reviewSubmissionMutationTokenSchemaV1,
    analysisViewToken: reviewAnalysisViewTokenSchemaV1.optional(),
  }),
  reviewDecisionActionSchemaV1,
);

const reviewPaginationShapeV1 = {
  total: z.number().int().nonnegative().safe(),
  nextOffset: z.number().int().nonnegative().safe().nullable(),
} as const;

function reviewEntrySummaryTransportSchemaAt(version: WorkshopEntryContentVersion) {
  return z.object({
    entryId: entryIdSchema,
    type: workshopEntryKindSchemaAt(version),
    label: workshopNormalizedLabelSchema,
    position: z.number().int().nonnegative().safe(),
    enabled: z.boolean(),
    excludeRecursion: z.boolean().nullable(),
    preventRecursion: z.boolean().nullable(),
    recursionWarning: z.boolean(),
  });
}

export type ReviewEntrySummaryTransport = z.infer<
  ReturnType<typeof reviewEntrySummaryTransportSchemaAt>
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

const reviewSubmissionSectionQuerySchemaV1 = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('package') }),
  z.object({
    kind: z.enum(['relations', 'entries', 'styles', 'assets', 'validation', 'feedback']),
    offset: z.number().int().nonnegative().safe().default(0),
  }),
  z.object({ kind: z.literal('entry'), entryId: entryIdSchema }),
  z.object({ kind: z.literal('readme') }),
  z.object({ kind: z.literal('style'), path: draftStylePathSchemaV1 }),
]);

function reviewEntrySectionTransportShape<Kind extends string>(kindSchema: z.ZodType<Kind>) {
  return z.object({
    kind: z.literal('entry'),
    entryId: entryIdSchema,
    type: kindSchema,
    preview: boundedReviewSourcePreviewSchemaV1,
    sourceByteLength: z.number().int().positive().safe(),
    truncated: z.boolean(),
  });
}
function refineReviewEntrySection(
  { preview, sourceByteLength, truncated }: Readonly<{ preview: string; sourceByteLength: number; truncated: boolean }>,
  context: z.RefinementCtx,
) {
  validateReviewPreviewLength(preview, sourceByteLength, truncated, context);
}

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

export const reviewSubmissionSectionQuerySchemaV2 = z.discriminatedUnion('kind', [
  ...reviewSubmissionSectionQuerySchemaV1.options,
  z.object({ kind: z.literal('opening-presets'), offset: z.number().int().nonnegative().safe().default(0) }),
  z.object({ kind: z.literal('opening-preset'), entryId: entryIdSchema }),
]);
/**
 * V3 entry list and entry sections name their entry-content version
 * (`contentVersion`) and the kinds of that version.
 */
export const reviewSubmissionSectionTransportSchemaV3 = z.discriminatedUnion('kind', [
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
  z.object({ kind: z.literal('opening-presets'), items: z.array(z.object({
    entryId: entryIdSchema, displayName: workshopNormalizedLabelSchema, scope: z.enum(['complete', 'partial']), position: z.number().int().nonnegative(),
  })).max(OPENING_PRESETS_PER_PACKAGE), ...reviewPaginationShapeV1 }),
  z.object({ kind: z.literal('opening-preset'), entryId: entryIdSchema, preset: openingPresetContentSchema }),
  byWorkshopEntryContentVersion((version: WorkshopEntryContentVersion) => z.object({
    kind: z.literal('entries'),
    contentVersion: z.literal(version),
    items: z.array(reviewEntrySummaryTransportSchemaAt(version))
      .max(WORKSHOP_REVIEW_SECTION_PAGE_SIZE),
    ...reviewPaginationShapeV1,
  })),
  byWorkshopEntryContentVersion((version: WorkshopEntryContentVersion) => (
    reviewEntrySectionTransportShape(workshopEntryKindSchemaAt(version))
      .extend({ contentVersion: z.literal(version) })
      .superRefine(refineReviewEntrySection)
  )),
]);

export const reviewSubmissionSectionTransportCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 3,
  dataSchema: reviewSubmissionSectionTransportSchemaV3,
});
export const reviewSubmissionSectionTransportResponseSchemaV3 = reviewSubmissionSectionTransportCodec.currentSchema;
export type ReviewSubmissionSectionQueryV2 = z.infer<typeof reviewSubmissionSectionQuerySchemaV2>;
export type ReviewSubmissionSectionTransport = z.infer<typeof reviewSubmissionSectionTransportSchemaV3>;

export const reviewSubmissionDetailTransportSchemaV4 = z.object({
  submission: reviewQueueItemTransportSchemaV1,
  /** The MOD owner by name and @username; null for official DLC. */
  publisher: workshopPublisherReferenceSchemaV1.nullable(),
  mutationToken: reviewSubmissionMutationTokenSchemaV1,
  locatorOptions: reviewLocatorOptionsTransportSchemaV1,
  validation: reviewValidationSummaryTransportSchemaV1,
  diff: reviewDiffMetadataTransportSchemaV1,
  resolution: reviewResolutionSummaryTransportSchemaV1,
  contentSummary: reviewSubmissionContentSummaryTransportSchemaV2,
  // Opt-in first pages reuse the current section contract and its existing limits.
  initialSections: z.array(reviewSubmissionSectionTransportSchemaV3).max(7)
    .refine((sections) => sections.every((section) => [
      'entries', 'assets', 'readme', 'styles', 'opening-presets', 'validation', 'feedback',
    ].includes(section.kind)), 'Only bounded first-page sections may be bundled')
    .optional(),
  summary: packageSummaryInputSchema,
  tags: workshopPackageTagsSchema,
  relations: reviewRelationsSummaryTransportSchemaV1,
  decision: reviewDecisionTransportSchemaV2.nullable(),
});
/** V4 detail reads may bundle bounded current section pages, including scripts. */

export const reviewSubmissionDetailTransportCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 4,
  dataSchema: reviewSubmissionDetailTransportSchemaV4,
});
export const reviewSubmissionDetailTransportResponseSchemaV4 = reviewSubmissionDetailTransportCodec.currentSchema;
export type ReviewSubmissionDetailTransport = z.infer<typeof reviewSubmissionDetailTransportSchemaV4>;

/**
 * V2 raw entries name their entry-content version and its kinds; bodies are
 * returned as inert JSON text.
 */
export const reviewSubmissionEntryRawTransportSchemaV2 = byWorkshopEntryContentVersion(
  (version: WorkshopEntryContentVersion) => z.object({
    entryId: entryIdSchema,
    contentVersion: z.literal(version),
    type: workshopEntryKindSchemaAt(version),
    content: z.json(),
  }),
);

export const reviewSubmissionEntryRawTransportCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: reviewSubmissionEntryRawTransportSchemaV2,
});
export const reviewSubmissionEntryRawTransportResponseSchemaV2 = reviewSubmissionEntryRawTransportCodec.currentSchema;

export type ReviewSubmissionEntryRawTransport = z.infer<
  typeof reviewSubmissionEntryRawTransportSchemaV2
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
export type ReviewQueueRowTransportV1 = z.infer<
  typeof reviewQueueRowTransportSchemaV1
>;
export type ReviewQueueTransportV1 = z.infer<
  typeof reviewQueueTransportSchemaV1
>;
export type ReviewResolutionSummaryTransportV1 = z.infer<
  typeof reviewResolutionSummaryTransportSchemaV1
>;
export type ReviewDiffMetadataTransportV1 = z.infer<
  typeof reviewDiffMetadataTransportSchemaV1
>;
export type ReviewSubmissionSectionQueryV1 = z.infer<
  typeof reviewSubmissionSectionQuerySchemaV1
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
export type CreateAuthorRejectedRevisionRequestCommandV1 = z.infer<
  typeof createAuthorRejectedRevisionRequestCommandSchemaV1
>;
export type AuthorRejectedRevisionTransportV1 = z.infer<
  typeof authorRejectedRevisionTransportSchemaV1
>;
