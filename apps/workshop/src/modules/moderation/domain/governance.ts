import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  dlcPackageSchemaV1,
  modPackageSchemaV1,
  packageVersionSchema,
  publisherIdSchema,
} from '@/modules/content/domain';

import {
  WorkshopModerationProtocolSchemaVersion,
  workshopPackageAvailabilityRevisionSchema,
  workshopPackageAvailabilitySchema,
  workshopPackageAvailabilityUpdatedAtSchema,
  workshopModerationPackageRecordIdSchema,
} from './contracts';

export const WORKSHOP_PACKAGE_GOVERNANCE_MAX_ITEMS = 100;
export const WorkshopPackageGovernanceSchemaVersion = 2 as const;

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

export const workshopPackageGovernanceItemSchemaV2 = z.object({
  packageRecordId: workshopModerationPackageRecordIdSchema,
  packageId: z.union([
    dlcPackageSchemaV1.shape.id,
    modPackageSchemaV1.shape.id,
  ]),
  packageType: z.enum(['dlc', 'mod']),
  ownerPublisherId: publisherIdSchema.nullable(),
  firstPublishedAt: z.iso.datetime({ offset: true }),
  availability: workshopPackageAvailabilitySchema,
  availabilityRevision: workshopPackageAvailabilityRevisionSchema,
  availabilityUpdatedAt: workshopPackageAvailabilityUpdatedAtSchema,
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
  const withdrawn = item.availability === 'withdrawn';
  if (withdrawn !== (item.deletedAt !== null)) {
    context.addIssue({
      code: 'custom',
      path: ['availability'],
      message: 'Governance availability and deletion state must agree',
    });
  }
  if ((item.availabilityRevision % 2 === 0) !== !withdrawn) {
    context.addIssue({
      code: 'custom',
      path: ['availabilityRevision'],
      message: 'Available governance revisions must be even and withdrawn revisions odd',
    });
  }
  if (
    item.deletedAt !== null
    && Date.parse(item.deletedAt) !== Date.parse(item.availabilityUpdatedAt)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['deletedAt'],
      message: 'Governance withdrawal time must match its availability transition',
    });
  }
  if (Date.parse(item.updatedAt) < Date.parse(item.availabilityUpdatedAt)) {
    context.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Governance update time cannot predate its availability transition',
    });
  }
});

export const workshopPackageGovernanceReadModelSchemaV2 = z.object({
  items: z.array(workshopPackageGovernanceItemSchemaV2)
    .max(WORKSHOP_PACKAGE_GOVERNANCE_MAX_ITEMS),
  nextCursor: workshopPackageGovernanceCursorSchemaV1.nullable(),
});

export const workshopPackageGovernanceResponseSchemaV2 = createEnvelopeSchema(
  WorkshopPackageGovernanceSchemaVersion,
  workshopPackageGovernanceReadModelSchemaV2,
);

const legacyWorkshopPackageGovernanceItemReadSchema = z.object({
  ...workshopPackageGovernanceItemSchemaV1.shape,
  availability: workshopPackageAvailabilitySchema,
  availabilityRevision: z.null(),
  availabilityUpdatedAt: z.null(),
});

const legacyWorkshopPackageGovernanceReadDataSchema = z.object({
  sourceGovernanceSchemaVersion: z.literal(1),
  items: z.array(legacyWorkshopPackageGovernanceItemReadSchema)
    .max(WORKSHOP_PACKAGE_GOVERNANCE_MAX_ITEMS),
  nextCursor: workshopPackageGovernanceCursorSchemaV1.nullable(),
});

const currentWorkshopPackageGovernanceReadDataSchema = z.object({
  sourceGovernanceSchemaVersion: z.literal(2),
  ...workshopPackageGovernanceReadModelSchemaV2.shape,
});

export const workshopPackageGovernanceReadDataSchema = z.discriminatedUnion(
  'sourceGovernanceSchemaVersion',
  [
    legacyWorkshopPackageGovernanceReadDataSchema,
    currentWorkshopPackageGovernanceReadDataSchema,
  ],
);

const workshopPackageGovernanceResponseReader = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopPackageGovernanceSchemaVersion,
  dataSchema: workshopPackageGovernanceReadDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    workshopPackageGovernanceResponseSchemaV1,
    workshopPackageGovernanceResponseSchemaV2,
  ]),
  migrate: (persisted) => persisted.schemaVersion === 1
    ? {
        sourceGovernanceSchemaVersion: 1 as const,
        items: persisted.data.items.map((item) => ({
          ...item,
          availability: item.deletedAt === null
            ? 'available' as const
            : 'withdrawn' as const,
          availabilityRevision: null,
          availabilityUpdatedAt: null,
        })),
        nextCursor: persisted.data.nextCursor,
      }
    : {
        sourceGovernanceSchemaVersion: 2 as const,
        ...persisted.data,
      },
});

const workshopPackageGovernanceResponseWriter = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopPackageGovernanceSchemaVersion,
  dataSchema: workshopPackageGovernanceReadModelSchemaV2,
  persistedSchema: workshopPackageGovernanceResponseSchemaV2,
  migrate: (persisted) => persisted.data,
});

/** V1/V2 response reader with V2-only writer methods. */
export const workshopPackageGovernanceResponseCodec = Object.freeze({
  ...workshopPackageGovernanceResponseReader,
  currentSchema: workshopPackageGovernanceResponseWriter.currentSchema,
  encode: workshopPackageGovernanceResponseWriter.encode,
  encodeJson: workshopPackageGovernanceResponseWriter.encodeJson,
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
export type WorkshopPackageGovernanceItemV1 = z.infer<
  typeof workshopPackageGovernanceItemSchemaV1
>;
export type WorkshopPackageGovernanceReadModelV1 = z.infer<
  typeof workshopPackageGovernanceReadModelSchemaV1
>;
export type WorkshopPackageGovernanceItemV2 = z.infer<
  typeof workshopPackageGovernanceItemSchemaV2
>;
export type WorkshopPackageGovernanceReadModelV2 = z.infer<
  typeof workshopPackageGovernanceReadModelSchemaV2
>;
export type WorkshopPackageGovernanceReadData = z.infer<
  typeof workshopPackageGovernanceReadDataSchema
>;
