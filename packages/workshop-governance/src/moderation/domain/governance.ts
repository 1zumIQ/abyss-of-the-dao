import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import { WORKSHOP_PACKAGE_TYPES } from '@daoyuan/content/workshop-identity';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import {
  addPublishedWorkIssues,
  publishedWorkShape,
  workshopAdminSearchSchemaV1,
  workshopPublisherDisplayNameSchemaV1,
} from '@daoyuan/workshop-governance/identity/domain';

const WORKSHOP_PACKAGE_GOVERNANCE_MAX_ITEMS = 100;
export const WorkshopPackageGovernanceSchemaVersion = 1 as const;

const workshopPackageGovernanceTypeFilterSchema = z.enum(['all', ...WORKSHOP_PACKAGE_TYPES]);
const workshopPackageGovernanceDeletionFilterSchema = z.enum([
  'all',
  'active',
  'deleted',
]);

export const workshopPackageGovernanceCursorSchemaV1 = z.object({
  firstPublishedAt: z.iso.datetime({ offset: true }),
  packageId: packageIdSchemaV1,
});

export const listWorkshopPackageGovernanceQuerySchemaV1 = z.object({
  /** Matches the work's title, its publisher's name or its package ID. */
  search: workshopAdminSearchSchemaV1.default(''),
  packageType: workshopPackageGovernanceTypeFilterSchema.default('all'),
  deletion: workshopPackageGovernanceDeletionFilterSchema.default('all'),
  cursor: workshopPackageGovernanceCursorSchemaV1.nullable().default(null),
  limit: z.number().int().min(1).max(WORKSHOP_PACKAGE_GOVERNANCE_MAX_ITEMS)
    .default(50),
});

/** One published work: named by its latest release and its publisher, with the availability token moderation needs. */
export const workshopPackageGovernanceItemSchemaV1 = z.object({
  ...publishedWorkShape,
  /** Null for official DLC, which has no publisher. */
  publisherDisplayName: workshopPublisherDisplayNameSchemaV1.nullable(),
  firstPublishedAt: z.iso.datetime({ offset: true }),
}).superRefine((item, context) => {
  addPublishedWorkIssues(item, context);
  const publisherMatchesType = item.packageType === 'dlc'
    ? item.publisherDisplayName === null
    : item.publisherDisplayName !== null;
  if (!publisherMatchesType) {
    context.addIssue({
      code: 'custom',
      path: ['publisherDisplayName'],
      message: 'DLC governance rows are ownerless while MOD rows require a publisher',
    });
  }
});

export const workshopPackageGovernanceReadModelSchemaV1 = z.object({
  items: z.array(workshopPackageGovernanceItemSchemaV1)
    .max(WORKSHOP_PACKAGE_GOVERNANCE_MAX_ITEMS),
  nextCursor: workshopPackageGovernanceCursorSchemaV1.nullable(),
});

export const workshopPackageGovernanceResponseCodec =
  createCurrentVersionedEnvelopeCodec({
    schemaVersion: WorkshopPackageGovernanceSchemaVersion,
    dataSchema: workshopPackageGovernanceReadModelSchemaV1,
  });

export type WorkshopPackageGovernanceTypeFilter = z.infer<
  typeof workshopPackageGovernanceTypeFilterSchema
>;
export type WorkshopPackageGovernanceDeletionFilter = z.infer<
  typeof workshopPackageGovernanceDeletionFilterSchema
>;
export type WorkshopPackageGovernanceCursorV1 = z.infer<
  typeof workshopPackageGovernanceCursorSchemaV1
>;
export type ListWorkshopPackageGovernanceQueryV1 = z.infer<
  typeof listWorkshopPackageGovernanceQuerySchemaV1
>;
export type WorkshopPackageGovernanceReadModelV1 = z.infer<
  typeof workshopPackageGovernanceReadModelSchemaV1
>;
