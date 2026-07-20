import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  dlcPackageSchemaV1,
  modPackageSchemaV1,
  packageVersionSchema,
  publisherIdSchema,
} from '@/modules/content/domain';

import {
  WorkshopModerationProtocolSchemaVersion,
  workshopModerationPackageRecordIdSchema,
} from './contracts';

export const WORKSHOP_PACKAGE_GOVERNANCE_MAX_ITEMS = 100;

export const workshopPackageGovernanceTypeFilterSchema = z.enum([
  'all',
  'dlc',
  'mod',
]);
export const workshopPackageGovernanceDeletionFilterSchema = z.enum([
  'all',
  'active',
  'deleted',
]);

export const workshopPackageGovernanceCursorSchemaV1 = z.object({
  firstPublishedAt: z.iso.datetime({ offset: true }),
  packageId: z.union([
    dlcPackageSchemaV1.shape.id,
    modPackageSchemaV1.shape.id,
  ]),
});

export const listWorkshopPackageGovernanceQuerySchemaV1 = z.object({
  packageType: workshopPackageGovernanceTypeFilterSchema.default('all'),
  deletion: workshopPackageGovernanceDeletionFilterSchema.default('all'),
  cursor: workshopPackageGovernanceCursorSchemaV1.nullable().default(null),
  limit: z.number().int().min(1).max(WORKSHOP_PACKAGE_GOVERNANCE_MAX_ITEMS)
    .default(50),
});

export const workshopPackageGovernanceReleaseSummarySchemaV1 = z.object({
  version: packageVersionSchema,
  publishedAt: z.iso.datetime({ offset: true }),
});

export const workshopPackageGovernanceItemSchemaV1 = z.object({
  packageRecordId: workshopModerationPackageRecordIdSchema,
  packageId: z.union([
    dlcPackageSchemaV1.shape.id,
    modPackageSchemaV1.shape.id,
  ]),
  packageType: z.enum(['dlc', 'mod']),
  ownerPublisherId: publisherIdSchema.nullable(),
  firstPublishedAt: z.iso.datetime({ offset: true }),
  deletedAt: z.iso.datetime({ offset: true }).nullable(),
  updatedAt: z.iso.datetime({ offset: true }),
  latestRelease: workshopPackageGovernanceReleaseSummarySchemaV1,
  releaseCount: z.number().int().positive().safe(),
}).superRefine((item, context) => {
  const ownerMatchesType = item.packageType === 'dlc'
    ? item.ownerPublisherId === null
    : item.ownerPublisherId !== null;
  if (!ownerMatchesType) {
    context.addIssue({
      code: 'custom',
      path: ['ownerPublisherId'],
      message: 'DLC governance rows are ownerless while MOD rows require a publisher',
    });
  }
  if (!item.packageId.startsWith(`${item.packageType}:`)) {
    context.addIssue({
      code: 'custom',
      path: ['packageId'],
      message: 'Governance package identity must match its package type',
    });
  }
});

export const workshopPackageGovernanceReadModelSchemaV1 = z.object({
  items: z.array(workshopPackageGovernanceItemSchemaV1)
    .max(WORKSHOP_PACKAGE_GOVERNANCE_MAX_ITEMS),
  nextCursor: workshopPackageGovernanceCursorSchemaV1.nullable(),
});

export const workshopPackageGovernanceResponseSchemaV1 = createEnvelopeSchema(
  WorkshopModerationProtocolSchemaVersion,
  workshopPackageGovernanceReadModelSchemaV1,
);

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
export type WorkshopPackageGovernanceItemV1 = z.infer<
  typeof workshopPackageGovernanceItemSchemaV1
>;
export type WorkshopPackageGovernanceReadModelV1 = z.infer<
  typeof workshopPackageGovernanceReadModelSchemaV1
>;
