import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
} from '@daoyuan/schema/versioned-envelope';
import { OPENING_PRESETS_PER_PACKAGE, openingPresetContentSchema } from '@daoyuan/domain/opening/contracts';
import { normalizedPrivateImageMetadataSchemaV1 } from '@daoyuan/domain/assets';
import * as z from 'zod';

import {
  assetIdSchema,
  assetPathSchemaV1,
  entryIdSchema,
  packageSummaryInputSchema,
  packageIdSchemaV1,
  stylePathSchemaV1,
  workshopRelationKindSchema,
} from '@daoyuan/domain/mod-content/primitives';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import {
  packageIdentitySchemaV1,
  packageTypeSchemaV1,
  packageVersionSchema,
  publisherIdSchema,
} from '@daoyuan/domain/mod-content/manifest';
import { semverRangeSchema } from '@daoyuan/domain/mod-content/semver-policy';
import { WORKSHOP_PACKAGE_TYPES } from '@daoyuan/content/workshop-identity';
import {
  byWorkshopEntryContentVersion,
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopReplacementContentVersionSchema,
  workshopReplacementEntrySchema,
  workshopEntryKindsAt,
  workshopEntryContentVersionHasOperations,
  workshopEntryKindSchemaAt,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import {
  WORKSHOP_ENTRY_PATCH_LIMITS,
  workshopEntryPatchTargetSchema,
} from '@daoyuan/domain/entry-patch';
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
  reviewEntryDiffSchemaV1,
  reviewJsonValueChangeSchemaV1,
  WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS,
} from '@daoyuan/domain/content-diff';
import {
  workshopPublisherReferenceSchemaV1,
  workshopRoleSchema,
} from '@daoyuan/workshop-governance/identity/domain';
import { MAX_README_PREVIEW_BYTES } from '@daoyuan/domain/readme-preview/limits';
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
  validationCheckStaleReasonSchemaV1,
  validationFindingSummarySchemaV1,
} from '@daoyuan/validation/domain';

import {
  MAX_REVIEW_FEEDBACK_ITEMS,
  MAX_REVIEW_NOTE_CHARS,
  MAX_REVIEW_QUEUE_PAGE_SIZE,
  MAX_REVIEW_REASON_CHARS,
  refineOwnerByPackageType,
  refinePackageTypeById,
  refineReviewDeskPageSize,
  reviewQueueCursorSchemaV1,
  reviewQueueRowSchemaV1,
  reviewUnavailableQueueItemSchemaV1,
  reviewQueueLaneCountsSchemaV1,
  reviewDecisionActionSchemaV1,
  reviewSubmissionIdSchema,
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
  refinePackageTypeById(packageId, packageType, context);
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

const queueRowShape = reviewQueueRowSchemaV1.shape;

/**
 * A waiting submission as the desk lists it: the submission, its publisher by name, whether it
 * is a new work or an update and from which version, its submission-time checks, and what it
 * carries. Per-row diff sizes are not here: they need the full content and its baseline. Unlike
 * the server's row, a reader strips fields it does not know.
 */
export const reviewQueueRowTransportSchemaV1 = z.object({
  submission: reviewQueueItemTransportSchemaV1,
  publisher: queueRowShape.publisher,
  baseVersion: queueRowShape.baseVersion,
  checks: z.object(queueRowShape.checks.shape),
  contents: z.object(queueRowShape.contents.shape),
  /** Who has the submission open, most recently seen first; a second decision fails. */
  reviewers: z.array(reviewPresenceReviewerTransportSchemaV1).max(MAX_REVIEW_PRESENCE_REVIEWERS),
}).superRefine(({ submission, publisher }, context) => {
  refineOwnerByPackageType(submission.packageType, publisher, context, ['publisher']);
});

/**
 * The desk's Waiting tab: one oldest-first page of a lane with every lane's count. The desk
 * reads it as a first-party page projection (schema evolution §2.1) that changes in place:
 * shipped bytes are rejected and an open desk refreshes. The operator CLI (`daoyuan workshop
 * submission list`) also reads it, from Workshops deployed before or after its checkout, so
 * `nextCursor` and the `submissionId`, `packageId`, `version`, `packageType`, `displayName`
 * and `submittedAt` of each `items[].submission` keep their names and meaning in this version;
 * any other change to them takes a new envelope version.
 */
export const reviewQueueTransportSchemaV1 = z.object({
  allowedPackageTypes: reviewAllowedPackageTypesSchemaV1,
  lanes: reviewQueueLaneCountsSchemaV1,
  items: z.array(reviewQueueRowTransportSchemaV1)
    .max(MAX_REVIEW_QUEUE_PAGE_SIZE),
  /** Rows of this page that failed verification, by identity only; added in place, absent before. */
  unavailable: z.array(reviewUnavailableQueueItemSchemaV1)
    .max(MAX_REVIEW_QUEUE_PAGE_SIZE)
    .default([]),
  nextCursor: reviewQueueCursorSchemaV1.nullable(),
}).superRefine(refineReviewDeskPageSize);

export const reviewQueueTransportResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  reviewQueueTransportSchemaV1,
);

/**
 * Decision responses are current-only v2: every server writes v2 and no
 * response is persisted, so a stale response fails closed and the page
 * refreshes. Display labels belong to i18n.
 */
const reviewerTransportSchemaV2 = z.object({
  role: z.enum([workshopRoleSchema.enum.moderator, workshopRoleSchema.enum.admin]),
});

const reviewDecisionTransportIdentityShapeV2 = {
  reviewer: reviewerTransportSchemaV2,
  decidedAt: z.iso.datetime({ offset: true }),
} as const;

export const reviewDecisionTransportSchemaV2 = z.discriminatedUnion('outcome', [
  z.object({
    ...reviewDecisionTransportIdentityShapeV2,
    outcome: z.literal('approved'),
    note: normalizedTextSchema.max(MAX_REVIEW_NOTE_CHARS).nullable(),
    releasePublication: z.object({
      releasePublicationId: releasePublicationIdSchema,
      status: releasePublicationStatusSchema,
    }),
  }),
  z.object({
    ...reviewDecisionTransportIdentityShapeV2,
    outcome: z.literal('rejected'),
    reason: workshopNormalizedLabelSchema.max(MAX_REVIEW_REASON_CHARS),
    feedbackCount: z.number().int().nonnegative().max(MAX_REVIEW_FEEDBACK_ITEMS),
  }),
]);
export const reviewDecisionTransportResponseSchemaV2 = createEnvelopeSchema(2, reviewDecisionTransportSchemaV2);
export const reviewDecisionTransportCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: reviewDecisionTransportSchemaV2,
});
export type ReviewDecisionTransportV2 = z.infer<typeof reviewDecisionTransportSchemaV2>;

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

/** At most this many ineligible releases are named; the count states the rest. */
export const WORKSHOP_REVIEW_INELIGIBLE_RELEASE_MAX_ITEMS = 32;

/**
 * A historical release the resolver may not select because it conflicts with
 * a card component: its exact version and the components it names.
 */
const reviewIneligibleReleaseTransportSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  componentIds: z.array(workshopNormalizedLabelSchema).min(1).max(64),
});

/**
 * Resolver version 2 knows only the core and packages as nodes. Ineligible
 * releases were added in place with that version; the detail is a first-party
 * page projection, so a page that predates them refreshes.
 */
export const reviewResolutionSummaryTransportSchemaV1 = z.object({
  resolverVersion: z.literal(ResolverVersion),
  resolvable: z.boolean(),
  compatibleCoreVersions: z.array(packageVersionSchema),
  attemptCount: z.number().int().positive().safe(),
  failedAttemptCount: z.number().int().nonnegative().safe(),
  ineligibleReleases: z.array(reviewIneligibleReleaseTransportSchemaV1)
    .max(WORKSHOP_REVIEW_INELIGIBLE_RELEASE_MAX_ITEMS),
  ineligibleReleaseCount: z.number().int().nonnegative().safe(),
}).superRefine(({ ineligibleReleases, ineligibleReleaseCount }, context) => {
  if (
    ineligibleReleaseCount < ineligibleReleases.length
    || (ineligibleReleases.length < WORKSHOP_REVIEW_INELIGIBLE_RELEASE_MAX_ITEMS
      && ineligibleReleaseCount !== ineligibleReleases.length)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['ineligibleReleaseCount'],
      message: 'Ineligible release count must match its bounded list',
    });
  }
});

const reviewValidationEvidenceTransportSchemaV1 = z.object({
  isStale: z.boolean(),
  staleReasons: z.array(validationCheckStaleReasonSchemaV1).max(2),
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
  styles: z.array(stylePathSchemaV1)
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

/** One side of a changed entry that is an in-place replacement, by the entry it patches. */
const reviewDiffReplacementSideTransportSchemaV1 = z.object({
  target: workshopEntryPatchTargetSchema,
}).nullable();

/**
 * A visible entry change that is an in-place replacement on either side:
 * `before` describes the baseline entry and `after` the submitted one; null
 * there is an addition or no entry at all.
 */
export const reviewDiffReplacementTransportSchemaV1 = z.object({
  entryId: entryIdSchema,
  before: reviewDiffReplacementSideTransportSchemaV1,
  after: reviewDiffReplacementSideTransportSchemaV1,
}).refine(
  ({ before, after }) => before !== null || after !== null,
  'A diff replacement must be a replacement on at least one side',
);

/**
 * Visible entries that changed from one kind to another in the same way: the
 * same fields, each with its change when every entry made the same one, or
 * `varies` when the entries differ there.
 */
const reviewDiffConversionTransportSchemaV1 = z.object({
  beforeType: workshopEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  afterType: workshopEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  entryIds: z.array(entryIdSchema).min(2).max(WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryChanges),
  fields: z.array(z.discriminatedUnion('kind', [
    ...reviewJsonValueChangeSchemaV1.options,
    z.object({ kind: z.literal('varies'), pointer: z.string() }),
  ])).min(1),
});

/**
 * Current diff responses admit tagged script entries. Review states which
 * visible entry changes are in-place replacements beside the shared bounded
 * diff, names the visible entries and groups the ones converted alike.
 * `replacements`, `entryLabels` and `conversions` were added in place and
 * default to none, so pages and servers on either side of the change keep
 * reading each other.
 */
const reviewSubmissionDiffTransportSchemaV2 = z.intersection(
  reviewDiffDataTransportSchemaV2,
  z.object({
    replacements: z.array(reviewDiffReplacementTransportSchemaV1)
      .max(WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryChanges)
      .refine(
        (replacements) => new Set(replacements.map(({ entryId }) => entryId)).size === replacements.length,
        'Diff replacements must name each entry once',
      )
      .default([]),
    entryLabels: z.record(entryIdSchema, z.string()).default({}),
    conversions: z.array(reviewDiffConversionTransportSchemaV1)
      .refine(
        (conversions) => {
          const ids = conversions.flatMap(({ entryIds }) => entryIds);
          return new Set(ids).size === ids.length;
        },
        'Diff conversions must hold each entry once',
      )
      .default([]),
  }),
);

export const reviewDiffDataTransportCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: reviewSubmissionDiffTransportSchemaV2,
});
export type ReviewSubmissionDiffTransport = z.infer<typeof reviewSubmissionDiffTransportSchemaV2>;
export type ReviewDiffConversionTransportV1 = z.infer<typeof reviewDiffConversionTransportSchemaV1>;
export type ReviewDiffReplacementTransportV1 = z.infer<typeof reviewDiffReplacementTransportSchemaV1>;

const reviewDiffTextPathSchemaV1 = z.union([z.literal('README.md'), stylePathSchemaV1]);

/** What a reader opens in the diff: the package's fields, one changed entry, or one changed text file. */
const reviewDiffChangeQuerySchemaV1 = z.union([
  z.strictObject({ section: z.literal('package') }),
  z.strictObject({ entryId: entryIdSchema }),
  z.strictObject({ path: reviewDiffTextPathSchemaV1 }),
]);
export type ReviewDiffChangeQueryV1 = z.infer<typeof reviewDiffChangeQuerySchemaV1>;

export function parseReviewDiffChangeSearch(search: URLSearchParams): ReviewDiffChangeQueryV1 | null {
  if (search.size !== 1) return null;
  return reviewDiffChangeQuerySchemaV1.safeParse(Object.fromEntries(search)).data ?? null;
}

/**
 * What a reader opened, with every value the bounded diff leaves out: the
 * package's changed fields, an entry's, its Regex/script body included, or
 * both sides of a text file. `imageLabels` names the images an entry change refers to.
 */
export const reviewDiffChangeTransportCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('package'),
      changes: z.array(reviewJsonValueChangeSchemaV1),
    }),
    z.object({
      kind: z.literal('entry'),
      contentVersion: z.literal(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
      change: reviewEntryDiffSchemaV1,
      imageLabels: z.record(assetIdSchema, workshopNormalizedLabelSchema),
    }),
    z.object({
      kind: z.literal('text'),
      path: reviewDiffTextPathSchemaV1,
      before: normalizedTextSchema.nullable(),
      after: normalizedTextSchema.nullable(),
    }),
  ]),
});
export type ReviewDiffChangeTransport = z.infer<typeof reviewDiffChangeTransportCodec.decodedSchema>['data'];

const reviewRelationTransportSchemaV1 = z.object({
  relation: workshopRelationKindSchema,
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

const reviewPaginationShapeV1 = {
  total: z.number().int().nonnegative().safe(),
  nextOffset: z.number().int().nonnegative().safe().nullable(),
} as const;

/**
 * One entry of the entry list. Every entry states its operation: an addition
 * carries its label and switches; an in-place replacement has none of its own
 * and names the entry it patches instead.
 */
function reviewEntrySummaryTransportSchemaAt(version: WorkshopEntryContentVersion) {
  const addition = z.object({
    entryId: entryIdSchema,
    type: workshopEntryKindSchemaAt(version),
    operation: z.literal('add'),
    label: workshopNormalizedLabelSchema,
    position: z.number().int().nonnegative().safe(),
    enabled: z.boolean(),
    excludeRecursion: z.boolean().nullable(),
    preventRecursion: z.boolean().nullable(),
    recursionWarning: z.boolean(),
  });
  if (!workshopEntryContentVersionHasOperations(version)) return addition;
  return z.discriminatedUnion('operation', [
    addition,
    z.object({
      entryId: entryIdSchema,
      type: workshopEntryKindSchemaAt(version),
      operation: z.literal('replace'),
      target: workshopEntryPatchTargetSchema,
      position: z.number().int().nonnegative().safe(),
    }),
  ]);
}

/** The operations an entry of a version may state. */
function reviewEntryOperationSchemaAt(version: WorkshopEntryContentVersion) {
  return workshopEntryContentVersionHasOperations(version)
    ? z.enum(['add', 'replace'])
    : z.literal('add');
}

export type ReviewEntrySummaryTransport = z.infer<
  ReturnType<typeof reviewEntrySummaryTransportSchemaAt>
>;
export type ReviewRelationsSummaryTransportV1 = z.infer<
  typeof reviewRelationsSummaryTransportSchemaV1
>;

const reviewStyleSummaryTransportSchemaV1 = z.object({
  path: stylePathSchemaV1,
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
  z.object({ kind: z.literal('style'), path: stylePathSchemaV1 }),
]);

function reviewEntrySectionTransportShape<Kind extends string>(
  kindSchema: z.ZodType<Kind>,
  operationSchema: z.ZodType<'add' | 'replace'>,
) {
  return z.object({
    kind: z.literal('entry'),
    entryId: entryIdSchema,
    type: kindSchema,
    /** A replacement previews its target and inline edits or patch identity. */
    operation: operationSchema,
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
  path: stylePathSchemaV1,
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
 * (`contentVersion`) and the kinds of that version. Each entry states its
 * operation, added in place: an in-place replacement names its target.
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
    reviewEntrySectionTransportShape(workshopEntryKindSchemaAt(version), reviewEntryOperationSchemaAt(version))
      .extend({ contentVersion: z.literal(version) })
      .superRefine(refineReviewEntrySection)
  )),
]);

export const reviewSubmissionSectionTransportCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 3,
  dataSchema: reviewSubmissionSectionTransportSchemaV3,
});
export type ReviewSubmissionSectionQueryV2 = z.infer<typeof reviewSubmissionSectionQuerySchemaV2>;

/** Page and API use the same exact query. An empty page search opens the default section. */
export function parseReviewSubmissionSectionSearch(
  search: URLSearchParams | Readonly<Record<string, string | string[] | undefined>>,
): ReviewSubmissionSectionQueryV2 | null | undefined {
  const params = new Map<string, string>();
  for (const [key, value] of search instanceof URLSearchParams ? search : Object.entries(search)) {
    if (value === undefined) continue;
    if (typeof value !== 'string' || params.has(key) || key === 'kind') return undefined;
    params.set(key, value);
  }
  if (params.size === 0) return null;
  const kind = params.get('section');
  params.delete('section');
  const offset = params.get('offset');
  if (offset !== undefined && !/^(?:0|[1-9]\d*)$/u.test(offset)) return undefined;
  const parsed = reviewSubmissionSectionQuerySchemaV2.safeParse({
    kind, ...Object.fromEntries(params), ...(offset === undefined ? {} : { offset: Number(offset) }),
  });
  // The query union strips unknown fields. Reject any that do not belong to this section.
  if (!parsed.success || [...params.keys()].some(key => !Object.hasOwn(parsed.data, key))) return undefined;
  return parsed.data;
}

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

/** The longest failure message a raw replacement carries. */
export const WORKSHOP_REVIEW_REPLACEMENT_FAILURE_MESSAGE_MAX_CHARS = 512;
/** At most this many issues of a rejected patched result are named. */
export const WORKSHOP_REVIEW_REPLACEMENT_ISSUE_MAX_ITEMS = 32;

const reviewReplacementPointerSchemaV1 = z.string().max(WORKSHOP_ENTRY_PATCH_LIMITS.pointerLength);
const reviewReplacementMessageSchemaV1 = z.string().max(WORKSHOP_REVIEW_REPLACEMENT_FAILURE_MESSAGE_MAX_CHARS);
const reviewReplacementIssuesSchemaV1 = z.array(z.object({
  pointer: reviewReplacementPointerSchemaV1,
  message: reviewReplacementMessageSchemaV1,
})).min(1).max(WORKSHOP_REVIEW_REPLACEMENT_ISSUE_MAX_ITEMS);

/**
 * Why a patch does not apply to its target's original: an operation failed
 * (including a failed `test`), the signed text patch names another base body,
 * does not apply to it or meets a JSON Patch that also changes the body, the
 * result changed an identifying field, or it is no valid content of the
 * target's kind.
 */
const reviewReplacementFailureTransportSchemaV1 = z.discriminatedUnion('reason', [
  z.object({
    reason: z.literal('operation-failed'),
    operationIndex: z.number().int().nonnegative().safe(),
    pointer: reviewReplacementPointerSchemaV1,
    message: reviewReplacementMessageSchemaV1,
  }),
  z.object({
    reason: z.enum(['text-base-mismatch', 'text-patch-invalid', 'text-body-changed']),
    pointer: reviewReplacementPointerSchemaV1,
    baseVersion: packageVersionSchema,
  }),
  z.object({ reason: z.literal('identity-changed'), issues: reviewReplacementIssuesSchemaV1 }),
  z.object({ reason: z.literal('content-invalid'), issues: reviewReplacementIssuesSchemaV1 }),
]);

/**
 * What a replacement does to its target: the exact original it was evaluated
 * on (with the owner version it came from) and the patched result, or why
 * neither can be shown.
 */
const reviewReplacementEffectTransportSchemaV1 = z.discriminatedUnion('status', [
  z.object({ status: z.literal('original-unavailable') }),
  z.object({
    status: z.literal('patch-invalid'),
    ownerVersion: packageVersionSchema,
    original: z.json(),
    failure: reviewReplacementFailureTransportSchemaV1,
  }),
  z.object({
    status: z.literal('patched'),
    ownerVersion: packageVersionSchema,
    original: z.json(),
    result: z.json(),
  }),
]);

const replacementEntries = workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION).map(kind =>
  workshopReplacementEntrySchema(kind, 'released').safeExtend({
    entryId: entryIdSchema,
    contentVersion: workshopReplacementContentVersionSchema,
    effect: reviewReplacementEffectTransportSchemaV1,
  }));

/**
 * V3 raw entries name their entry-content version, its kinds and their
 * operation. An addition returns its body as inert JSON text; an in-place
 * replacement returns its target, its ordered patch and what that patch makes
 * of the target's original.
 */
export const reviewSubmissionEntryRawTransportSchemaV3 = z.discriminatedUnion('operation', [
  byWorkshopEntryContentVersion((version: WorkshopEntryContentVersion) => z.object({
    entryId: entryIdSchema,
    contentVersion: z.literal(version),
    type: workshopEntryKindSchemaAt(version),
    operation: z.literal('add'),
    content: z.json(),
  })),
  z.discriminatedUnion('type', replacementEntries as [typeof replacementEntries[number], ...typeof replacementEntries]),
]);

export const reviewSubmissionEntryRawTransportCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 3,
  dataSchema: reviewSubmissionEntryRawTransportSchemaV3,
});

export type ReviewSubmissionEntryRawTransport = z.infer<
  typeof reviewSubmissionEntryRawTransportSchemaV3
>;
export type ReviewAddedEntryRawTransport = Extract<ReviewSubmissionEntryRawTransport, Readonly<{ operation: 'add' }>>;
export type ReviewReplacementEntryRawTransport = Extract<
  ReviewSubmissionEntryRawTransport,
  Readonly<{ operation: 'replace' }>
>;
export type ReviewReplacementEffectTransport = ReviewReplacementEntryRawTransport['effect'];

/**
 * The body an entry installs, as Review shows it: an addition's own content,
 * or the patched target of an in-place replacement. Null when a replacement's
 * result is unknown (its original is unavailable or its patch does not apply);
 * the bare patch never stands in for it. Script Review's source view reads a
 * script entry's reviewed code from it.
 */
export function reviewedEntryContent(entry: ReviewSubmissionEntryRawTransport): unknown {
  if (entry.operation === 'add') return entry.content;
  return entry.effect.status === 'patched' ? entry.effect.result : null;
}
export type ReviewReplacementFailureTransport = Extract<
  ReviewReplacementEffectTransport,
  Readonly<{ status: 'patch-invalid' }>
>['failure'];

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
/** The decision command with the submission its route names. */
export type ReviewDecisionRequestCommandV1 = ReviewDecisionTransportCommandV1['data'] & Readonly<{
  submissionId: string;
}>;
export type AuthorSubmissionRejectionTransportV1 = z.infer<
  typeof authorSubmissionRejectionTransportSchemaV1
>;
/** The revision command with the submission its route names. */
export type CreateAuthorRejectedRevisionRequestCommandV1 = z.infer<
  typeof createAuthorRejectedRevisionCommandSchemaV1
>['data'] & Readonly<{ submissionId: string }>;
export type AuthorRejectedRevisionTransportV1 = z.infer<
  typeof authorRejectedRevisionTransportSchemaV1
>;
