import { WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES } from '@/modules/assets/domain';
import { packageTitleInputSchema, packageVersionSchema } from '@/modules/content/domain';
import { releasePublicationIdSchema } from '@/modules/publication/domain/release-publication';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  WORKSHOP_MUTABLE_DRAFT_QUOTA_BYTES,
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
  workshopDraftAssetPreviewTargetSchemaV1,
  workshopDraftIdSchema,
  workshopPackageRecordIdSchema,
  workshopPackageSlugSchema,
  workshopPackageTypeSchema,
} from './contracts';

const timestampSchema = z.iso.datetime({ offset: true });
const releaseIdSchema = z.uuidv7();
const submissionIdSchema = z.uuidv7();
const validationRunIdSchema = z.uuidv7();

export const workshopAuthoringDashboardStageSchemaV1 = z.enum([
  'draft',
  'validating',
  'submitted',
  'awaiting_review',
  'rejected',
  'approved',
  'publishing',
  'publish_failed',
  'published',
  'removed',
]);

export const workshopAuthoringDashboardActionSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('edit'),
    draftId: workshopDraftIdSchema,
  }),
  z.strictObject({
    kind: z.literal('validation'),
    draftId: workshopDraftIdSchema,
    validationRunId: validationRunIdSchema,
  }),
  z.strictObject({
    kind: z.literal('review'),
    draftId: workshopDraftIdSchema,
    submissionId: submissionIdSchema,
  }),
  z.strictObject({
    kind: z.literal('revise'),
    submissionId: submissionIdSchema,
  }),
  z.strictObject({
    kind: z.literal('publication'),
    draftId: workshopDraftIdSchema,
    releasePublicationId: releasePublicationIdSchema,
  }),
  z.strictObject({
    kind: z.literal('release'),
    releaseId: releaseIdSchema,
  }),
  z.strictObject({
    kind: z.literal('next_version'),
    packageRecordId: workshopPackageRecordIdSchema,
  }),
]);

export const workshopAuthoringReleaseDescriptorSchemaV1 = z.strictObject({
  releaseId: releaseIdSchema,
  version: packageVersionSchema,
  publishedAt: timestampSchema,
});

/** Latest rejection summary for a package card; the excerpt is truncated server-side. */
export const workshopAuthoringDashboardRejectionSchemaV1 = z.strictObject({
  reasonExcerpt: z.string().min(1).max(280),
  decidedAt: timestampSchema,
});

export const workshopAuthoringDashboardPackageSchemaV1 = z.strictObject({
  packageRecordId: workshopPackageRecordIdSchema,
  packageId: z.string().min(1),
  packageType: workshopPackageTypeSchema,
  createdByProfileId: z.uuidv7().nullable(),
  slug: workshopPackageSlugSchema,
  displayName: packageTitleInputSchema,
  stage: workshopAuthoringDashboardStageSchemaV1,
  version: z.string().nullable(),
  isReadOnly: z.boolean(),
  removedAt: timestampSchema.nullable(),
  latestRelease: workshopAuthoringReleaseDescriptorSchemaV1.nullable(),
  // Same-version additive field: absent in older responses, readers default it to null.
  thumbnailPreview: workshopDraftAssetPreviewTargetSchemaV1.nullable().default(null),
  // Same-version additive field: absent in older responses, readers default it to null.
  latestRejection: workshopAuthoringDashboardRejectionSchemaV1.nullable().default(null),
  actions: z.array(workshopAuthoringDashboardActionSchemaV1).max(2),
  lastChangedAt: timestampSchema,
}).superRefine((item, context) => {
  if ((item.packageType === 'dlc') !== (item.createdByProfileId !== null)) {
    context.addIssue({
      code: 'custom',
      path: ['createdByProfileId'],
      message: 'Only DLC cards expose their creator profile audit identity',
    });
  }
});

export const workshopAuthoringUsageSchemaV1 = z.strictObject({
  mutableDraftBytes: z.number().int().nonnegative().safe(),
  mutableDraftQuotaBytes: z.literal(WORKSHOP_MUTABLE_DRAFT_QUOTA_BYTES),
  privateBlobBytes: z.number().int().nonnegative().safe(),
  privateBlobReservedBytes: z.number().int().nonnegative().safe(),
  privateBlobUsedBytes: z.number().int().nonnegative().safe(),
  privateBlobQuotaBytes: z.literal(WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES),
}).superRefine((usage, context) => {
  if (usage.privateBlobUsedBytes !== usage.privateBlobBytes + usage.privateBlobReservedBytes) {
    context.addIssue({
      code: 'custom',
      path: ['privateBlobUsedBytes'],
      message: 'Private Blob usage must include stored and reserved bytes',
    });
  }
});

export const workshopAuthoringUsageSchemaV2 = z.strictObject({
  unpublishedContentBytes: z.number().int().nonnegative().safe(),
  unpublishedContentQuotaBytes: z.literal(WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES),
  unpublishedPrivateBlobBytes: z.number().int().nonnegative().safe(),
  privateBlobReservedBytes: z.number().int().nonnegative().safe(),
  privateBlobUsedBytes: z.number().int().nonnegative().safe(),
  privateBlobQuotaBytes: z.literal(WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES),
}).superRefine((usage, context) => {
  if (
    usage.privateBlobUsedBytes
      !== usage.unpublishedPrivateBlobBytes + usage.privateBlobReservedBytes
  ) {
    context.addIssue({
      code: 'custom',
      path: ['privateBlobUsedBytes'],
      message: 'Private Blob usage must include normalized and reserved bytes',
    });
  }
});

export const workshopAuthoringDashboardCountsSchemaV1 = z.strictObject({
  ownedModCount: z.number().int().nonnegative().safe(),
  manageableDlcCount: z.number().int().nonnegative().safe(),
  mutableDraftCount: z.number().int().nonnegative().safe(),
  pendingReviewCount: z.number().int().nonnegative().safe(),
  publishedPackageCount: z.number().int().nonnegative().safe(),
});

/** Browser/RSC transport root: same-version additions are stripped by older readers. */
export const workshopAuthoringDashboardSchemaV1 = z.object({
  permissions: z.strictObject({
    canCreateMod: z.boolean(),
    canCreateDlc: z.boolean(),
  }),
  usage: workshopAuthoringUsageSchemaV1,
  counts: workshopAuthoringDashboardCountsSchemaV1,
  packages: z.array(workshopAuthoringDashboardPackageSchemaV1),
});

/** Current Dashboard data contract. API writers pair this with envelope version 2. */
export const workshopAuthoringDashboardSchemaV2 = z.object({
  permissions: z.strictObject({
    canCreateMod: z.boolean(),
    canCreateDlc: z.boolean(),
  }),
  usage: workshopAuthoringUsageSchemaV2,
  counts: workshopAuthoringDashboardCountsSchemaV1,
  packages: z.array(workshopAuthoringDashboardPackageSchemaV1),
});

function migrateAuthoringDashboardV1(
  dashboard: z.infer<typeof workshopAuthoringDashboardSchemaV1>,
) {
  return workshopAuthoringDashboardSchemaV2.parse({
    ...dashboard,
    usage: {
      unpublishedContentBytes: dashboard.usage.mutableDraftBytes,
      unpublishedContentQuotaBytes: WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
      unpublishedPrivateBlobBytes: dashboard.usage.privateBlobBytes,
      privateBlobReservedBytes: dashboard.usage.privateBlobReservedBytes,
      privateBlobUsedBytes: dashboard.usage.privateBlobUsedBytes,
      privateBlobQuotaBytes: dashboard.usage.privateBlobQuotaBytes,
    },
  });
}

/** Data reader used by persisted or in-process historical values. */
export const workshopAuthoringDashboardReaderSchema = z.union([
  workshopAuthoringDashboardSchemaV2,
  workshopAuthoringDashboardSchemaV1.transform(migrateAuthoringDashboardV1),
]);

/** HTTP reader binds each supported envelope version to its exact data shape. */
export const workshopAuthoringDashboardEnvelopeReaderSchema = z.union([
  createEnvelopeSchema(2, workshopAuthoringDashboardSchemaV2)
    .transform(({ data }) => data),
  createEnvelopeSchema(1, workshopAuthoringDashboardSchemaV1)
    .transform(({ data }) => migrateAuthoringDashboardV1(data)),
]);

export type WorkshopAuthoringDashboardStageV1 = z.infer<
  typeof workshopAuthoringDashboardStageSchemaV1
>;
export type WorkshopAuthoringDashboardActionV1 = z.infer<
  typeof workshopAuthoringDashboardActionSchemaV1
>;
export type WorkshopAuthoringReleaseDescriptorV1 = z.infer<
  typeof workshopAuthoringReleaseDescriptorSchemaV1
>;
export type WorkshopAuthoringDashboardRejectionV1 = z.infer<
  typeof workshopAuthoringDashboardRejectionSchemaV1
>;
export type WorkshopAuthoringDashboardPackageV1 = z.infer<
  typeof workshopAuthoringDashboardPackageSchemaV1
>;
export type WorkshopAuthoringDashboardV1 = z.infer<
  typeof workshopAuthoringDashboardSchemaV1
>;
export type WorkshopAuthoringDashboardV2 = z.infer<
  typeof workshopAuthoringDashboardSchemaV2
>;

/** First authenticated visit before the mutation boundary provisions a Workshop profile. */
export function createUnprovisionedAuthoringDashboard(): WorkshopAuthoringDashboardV2 {
  return workshopAuthoringDashboardSchemaV2.parse({
    permissions: { canCreateMod: true, canCreateDlc: false },
    usage: {
      unpublishedContentBytes: 0,
      unpublishedContentQuotaBytes: WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
      unpublishedPrivateBlobBytes: 0,
      privateBlobReservedBytes: 0,
      privateBlobUsedBytes: 0,
      privateBlobQuotaBytes: WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES,
    },
    counts: {
      ownedModCount: 0,
      manageableDlcCount: 0,
      mutableDraftCount: 0,
      pendingReviewCount: 0,
      publishedPackageCount: 0,
    },
    packages: [],
  });
}
