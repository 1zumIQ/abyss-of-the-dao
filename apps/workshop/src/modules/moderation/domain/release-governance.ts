import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  packageVersionSchema,
  publisherIdSchema,
} from '@/modules/content/domain';

import {
  workshopModerationPackageIdSchema,
  workshopModerationPackageRecordIdSchema,
  workshopPackageAvailabilityRevisionSchema,
  workshopPackageAvailabilitySchema,
  workshopPackageAvailabilityUpdatedAtSchema,
} from './contracts';
import {
  workshopModerationReleaseIdSchema,
  workshopPackageReleaseAvailabilitySchema,
  workshopPackageReleasePublishedAtSchema,
} from './release-contracts';

export const WORKSHOP_PACKAGE_RELEASE_GOVERNANCE_MAX_ITEMS = 50;
export const WorkshopPackageReleaseGovernanceSchemaVersion = 1 as const;

export const workshopPackageReleaseGovernanceCursorSchemaV1 = z.object({
  publishedAt: workshopPackageReleasePublishedAtSchema,
  releaseId: workshopModerationReleaseIdSchema,
});

export const listWorkshopPackageReleaseGovernanceQuerySchemaV1 = z.object({
  cursor: workshopPackageReleaseGovernanceCursorSchemaV1.nullable().default(null),
  limit: z.number()
    .int()
    .min(1)
    .max(WORKSHOP_PACKAGE_RELEASE_GOVERNANCE_MAX_ITEMS)
    .default(WORKSHOP_PACKAGE_RELEASE_GOVERNANCE_MAX_ITEMS),
});

export const workshopPackageReleaseGovernancePackageSchemaV1 = z.object({
  packageRecordId: workshopModerationPackageRecordIdSchema,
  packageId: workshopModerationPackageIdSchema,
  packageType: z.enum(['dlc', 'mod']),
  ownerPublisherId: publisherIdSchema.nullable(),
  firstPublishedAt: z.iso.datetime({ offset: true }),
  availability: workshopPackageAvailabilitySchema,
  availabilityRevision: workshopPackageAvailabilityRevisionSchema,
  availabilityUpdatedAt: workshopPackageAvailabilityUpdatedAtSchema,
}).superRefine((pkg, context) => {
  const ownerMatchesType = pkg.packageType === 'dlc'
    ? pkg.ownerPublisherId === null
    : pkg.ownerPublisherId !== null;
  if (!ownerMatchesType) {
    context.addIssue({
      code: 'custom',
      path: ['ownerPublisherId'],
      message: 'DLC governance packages are ownerless while MOD packages require a publisher',
    });
  }
  if (!pkg.packageId.startsWith(`${pkg.packageType}:`)) {
    context.addIssue({
      code: 'custom',
      path: ['packageId'],
      message: 'Release governance package identity must match its package type',
    });
  }
  const withdrawn = pkg.availability === 'withdrawn';
  if ((pkg.availabilityRevision % 2 === 0) !== !withdrawn) {
    context.addIssue({
      code: 'custom',
      path: ['availabilityRevision'],
      message: 'Available package revisions must be even and withdrawn revisions odd',
    });
  }
});

export const workshopPackageReleaseGovernanceItemSchemaV1 = z.object({
  releaseId: workshopModerationReleaseIdSchema,
  version: packageVersionSchema,
  publishedAt: workshopPackageReleasePublishedAtSchema,
  availability: workshopPackageReleaseAvailabilitySchema,
  availabilityRevision: workshopPackageAvailabilityRevisionSchema,
  availabilityUpdatedAt: workshopPackageAvailabilityUpdatedAtSchema,
  yankedAt: z.iso.datetime({ offset: true }).nullable(),
}).superRefine((release, context) => {
  const yanked = release.availability === 'yanked';
  if (yanked !== (release.yankedAt !== null)) {
    context.addIssue({
      code: 'custom',
      path: ['availability'],
      message: 'Release governance availability and yank state must agree',
    });
  }
  if ((release.availabilityRevision % 2 === 0) !== !yanked) {
    context.addIssue({
      code: 'custom',
      path: ['availabilityRevision'],
      message: 'Available release revisions must be even and yanked revisions odd',
    });
  }
  if (
    release.yankedAt !== null
    && Date.parse(release.yankedAt) !== Date.parse(release.availabilityUpdatedAt)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['yankedAt'],
      message: 'Release yank time must match its availability transition',
    });
  }
  if (
    Date.parse(release.availabilityUpdatedAt) < Date.parse(release.publishedAt)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['availabilityUpdatedAt'],
      message: 'Release availability time cannot predate publication',
    });
  }
});

export const workshopPackageReleaseGovernanceReadModelSchemaV1 = z.object({
  package: workshopPackageReleaseGovernancePackageSchemaV1,
  items: z.array(workshopPackageReleaseGovernanceItemSchemaV1)
    .max(WORKSHOP_PACKAGE_RELEASE_GOVERNANCE_MAX_ITEMS),
  nextCursor: workshopPackageReleaseGovernanceCursorSchemaV1.nullable(),
});

export const workshopPackageReleaseGovernanceResponseSchemaV1 =
  createEnvelopeSchema(
    WorkshopPackageReleaseGovernanceSchemaVersion,
    workshopPackageReleaseGovernanceReadModelSchemaV1,
  );

export const workshopPackageReleaseGovernanceResponseCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: WorkshopPackageReleaseGovernanceSchemaVersion,
    dataSchema: workshopPackageReleaseGovernanceReadModelSchemaV1,
    persistedSchema: workshopPackageReleaseGovernanceResponseSchemaV1,
    migrate: (persisted) => persisted.data,
  });

export type WorkshopPackageReleaseGovernanceCursorV1 = z.infer<
  typeof workshopPackageReleaseGovernanceCursorSchemaV1
>;
export type ListWorkshopPackageReleaseGovernanceQueryV1 = z.infer<
  typeof listWorkshopPackageReleaseGovernanceQuerySchemaV1
>;
export type WorkshopPackageReleaseGovernancePackageV1 = z.infer<
  typeof workshopPackageReleaseGovernancePackageSchemaV1
>;
export type WorkshopPackageReleaseGovernanceItemV1 = z.infer<
  typeof workshopPackageReleaseGovernanceItemSchemaV1
>;
export type WorkshopPackageReleaseGovernanceReadModelV1 = z.infer<
  typeof workshopPackageReleaseGovernanceReadModelSchemaV1
>;
