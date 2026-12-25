import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import { packageVersionSchema } from '@daoyuan/domain/mod-content/primitives';
import {
  addPublishedWorkIssues,
  isAvailableRevision,
  publishedWorkShape,
  workshopPackageAvailabilityRevisionSchema,
  workshopPackageAvailabilityUpdatedAtSchema,
  workshopPublisherReferenceSchemaV1,
} from '@daoyuan/workshop-governance/identity/domain';

import {
  workshopModerationReleaseIdSchema,
  workshopPackageReleaseAvailabilitySchema,
  workshopPackageReleasePublishedAtSchema,
} from './release-contracts';

const WORKSHOP_PACKAGE_RELEASE_GOVERNANCE_MAX_ITEMS = 50;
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

/**
 * The work a version page belongs to: named like a Works row by its latest release and its
 * publisher, with its version count and the availability token moderation needs.
 */
export const workshopPackageReleaseGovernancePackageSchemaV1 = z.object({
  ...publishedWorkShape,
  /** Null for official DLC, which has no publisher. */
  publisher: workshopPublisherReferenceSchemaV1.nullable(),
  firstPublishedAt: z.iso.datetime({ offset: true }),
  /**
   * The character and Worldbook entries of the highest available release, which the Wiki entries
   * tab lists; zero while every release is withdrawn.
   */
  wikiEntryCount: z.number().int().nonnegative().safe(),
  /** The operator who unlisted the work, at `availabilityUpdatedAt`; null while it is available. */
  unlistedBy: workshopPublisherReferenceSchemaV1.nullable(),
}).superRefine((pkg, context) => {
  addPublishedWorkIssues(pkg, context);
  const publisherMatchesType = pkg.packageType === 'dlc'
    ? pkg.publisher === null
    : pkg.publisher !== null;
  if (!publisherMatchesType) {
    context.addIssue({
      code: 'custom',
      path: ['publisher'],
      message: 'DLC governance packages are ownerless while MOD packages require a publisher',
    });
  }
  if ((pkg.availability === 'withdrawn') !== (pkg.unlistedBy !== null)) {
    context.addIssue({
      code: 'custom',
      path: ['unlistedBy'],
      message: 'Exactly the withdrawn packages name the operator who unlisted them',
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
  /** The operator who withdrew the version, at `availabilityUpdatedAt`; null while it is available. */
  withdrawnBy: workshopPublisherReferenceSchemaV1.nullable(),
}).superRefine((release, context) => {
  const yanked = release.availability === 'yanked';
  if (yanked !== (release.withdrawnBy !== null)) {
    context.addIssue({
      code: 'custom',
      path: ['withdrawnBy'],
      message: 'Exactly the yanked releases name the operator who withdrew them',
    });
  }
  if (isAvailableRevision(release.availabilityRevision) === yanked) {
    context.addIssue({
      code: 'custom',
      path: ['availabilityRevision'],
      message: 'Available release revisions must be even and yanked revisions odd',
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

export const workshopPackageReleaseGovernanceResponseCodec =
  createSingleVersionEnvelopeCodec({
    schemaVersion: WorkshopPackageReleaseGovernanceSchemaVersion,
    dataSchema: workshopPackageReleaseGovernanceReadModelSchemaV1,
  });

export type WorkshopPackageReleaseGovernanceCursorV1 = z.infer<
  typeof workshopPackageReleaseGovernanceCursorSchemaV1
>;
export type ListWorkshopPackageReleaseGovernanceQueryV1 = z.infer<
  typeof listWorkshopPackageReleaseGovernanceQuerySchemaV1
>;
export type WorkshopPackageReleaseGovernanceReadModelV1 = z.infer<
  typeof workshopPackageReleaseGovernanceReadModelSchemaV1
>;
