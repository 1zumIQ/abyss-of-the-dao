import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  dlcPackageSchemaV1,
  modPackageSchemaV1,
  normalizedTextSchema,
} from '@/modules/content/domain';
import { workshopProfileIdSchema } from '@/modules/identity/domain';

export const WorkshopModerationProtocolSchemaVersion = 1 as const;
export const WorkshopModerationAuditSchemaVersion = 1 as const;
export const WORKSHOP_MODERATION_REASON_MAX_LENGTH = 1_000;

export const workshopModerationPackageRecordIdSchema = z.uuidv7();
export const workshopModerationAuditEventIdSchema = z.uuidv7();
export const workshopModerationPackageIdSchema = z.union([
  dlcPackageSchemaV1.shape.id,
  modPackageSchemaV1.shape.id,
]);
export const workshopModerationReasonSchema = normalizedTextSchema
  .min(1)
  .max(WORKSHOP_MODERATION_REASON_MAX_LENGTH)
  .refine((value) => value === value.trim(), {
    message: 'Moderation reason must not have surrounding whitespace',
  });

export const workshopModerationExpectedDeletedAtSchema = z.iso
  .datetime({ offset: true })
  .nullable();
export const workshopModerationExpectedUpdatedAtSchema = z.iso.datetime({ offset: true });

export const softDeleteWorkshopPackageCommandSchemaV1 = createEnvelopeSchema(
  WorkshopModerationProtocolSchemaVersion,
  z.object({
    packageRecordId: workshopModerationPackageRecordIdSchema,
    expectedDeletedAt: workshopModerationExpectedDeletedAtSchema,
    expectedUpdatedAt: workshopModerationExpectedUpdatedAtSchema,
    reason: workshopModerationReasonSchema,
  }),
);

export const restoreWorkshopPackageCommandSchemaV1 = createEnvelopeSchema(
  WorkshopModerationProtocolSchemaVersion,
  z.object({
    packageRecordId: workshopModerationPackageRecordIdSchema,
    expectedDeletedAt: workshopModerationExpectedDeletedAtSchema,
    expectedUpdatedAt: workshopModerationExpectedUpdatedAtSchema,
    reason: workshopModerationReasonSchema,
  }),
);

export const workshopPackageModerationStateSchemaV1 = z.object({
  packageRecordId: workshopModerationPackageRecordIdSchema,
  packageId: workshopModerationPackageIdSchema,
  deletedAt: z.iso.datetime({ offset: true }).nullable(),
  deletedByProfileId: workshopProfileIdSchema.nullable(),
  updatedAt: z.iso.datetime({ offset: true }),
}).superRefine((state, context) => {
  if ((state.deletedAt === null) !== (state.deletedByProfileId === null)) {
    context.addIssue({
      code: 'custom',
      path: ['deletedAt'],
      message: 'Workshop package deletion state must be paired',
    });
  }
  if (
    state.deletedAt !== null
    && Date.parse(state.updatedAt) < Date.parse(state.deletedAt)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Workshop package update time cannot predate deletion',
    });
  }
});

export const workshopPackageModerationMutationSchemaV1 = z.object({
  value: workshopPackageModerationStateSchemaV1,
  changed: z.boolean(),
});

export const workshopPackageModerationHttpStateSchemaV1 = z.strictObject({
  packageRecordId: workshopModerationPackageRecordIdSchema,
  packageId: workshopModerationPackageIdSchema,
  deletedAt: z.iso.datetime({ offset: true }).nullable(),
  updatedAt: z.iso.datetime({ offset: true }),
});

export const workshopPackageModerationHttpMutationSchemaV1 = z.object({
  value: workshopPackageModerationHttpStateSchemaV1,
  changed: z.boolean(),
});

export const workshopPackageModerationHttpResponseSchemaV1 = createEnvelopeSchema(
  WorkshopModerationProtocolSchemaVersion,
  workshopPackageModerationHttpMutationSchemaV1,
);

export function projectWorkshopPackageModerationHttpMutation(
  mutation: WorkshopPackageModerationMutationV1,
): WorkshopPackageModerationHttpMutationV1 {
  return workshopPackageModerationHttpMutationSchemaV1.parse({
    value: {
      packageRecordId: mutation.value.packageRecordId,
      packageId: mutation.value.packageId,
      deletedAt: mutation.value.deletedAt,
      updatedAt: mutation.value.updatedAt,
    },
    changed: mutation.changed,
  });
}

const workshopModerationAuditStateSchemaV1 = z.strictObject({
  deletedAt: z.iso.datetime({ offset: true }).nullable(),
  deletedByProfileId: workshopProfileIdSchema.nullable(),
});

export const workshopModerationAuditDataSchemaV1 = z.object({
  action: z.enum(['soft_delete', 'restore']),
  actor: z.strictObject({
    profileId: workshopProfileIdSchema,
  }),
  target: z.strictObject({
    packageRecordId: workshopModerationPackageRecordIdSchema,
    packageId: workshopModerationPackageIdSchema,
  }),
  before: workshopModerationAuditStateSchemaV1,
  after: workshopModerationAuditStateSchemaV1,
  reason: workshopModerationReasonSchema,
}).superRefine((data, context) => {
  const beforeDeleted = data.before.deletedAt !== null;
  const beforeActorPresent = data.before.deletedByProfileId !== null;
  const afterDeleted = data.after.deletedAt !== null;
  const afterActorPresent = data.after.deletedByProfileId !== null;

  if (beforeDeleted !== beforeActorPresent) {
    context.addIssue({
      code: 'custom',
      path: ['before'],
      message: 'Audit before deletion state must be paired',
    });
  }
  if (afterDeleted !== afterActorPresent) {
    context.addIssue({
      code: 'custom',
      path: ['after'],
      message: 'Audit after deletion state must be paired',
    });
  }

  if (data.action === 'soft_delete') {
    if (beforeDeleted || !afterDeleted) {
      context.addIssue({
        code: 'custom',
        path: ['action'],
        message: 'Soft-delete audit must transition an active package to deleted',
      });
    }
    if (data.after.deletedByProfileId !== data.actor.profileId) {
      context.addIssue({
        code: 'custom',
        path: ['after', 'deletedByProfileId'],
        message: 'Soft-delete audit actor must own the resulting deletion state',
      });
    }
  } else if (!beforeDeleted || afterDeleted) {
    context.addIssue({
      code: 'custom',
      path: ['action'],
      message: 'Restore audit must transition a deleted package to active',
    });
  }
});

export const workshopModerationAuditEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopModerationAuditSchemaVersion,
  workshopModerationAuditDataSchemaV1,
);

export const workshopModerationAuditCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopModerationAuditSchemaVersion,
  dataSchema: workshopModerationAuditDataSchemaV1,
  persistedSchema: workshopModerationAuditEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const workshopModerationErrorCodeSchema = z.enum([
  'PACKAGE_NOT_FOUND',
  'PACKAGE_STATE_CONFLICT',
  'MODERATION_DATA_INTEGRITY_FAILED',
]);

export type SoftDeleteWorkshopPackageCommandV1 = z.infer<
  typeof softDeleteWorkshopPackageCommandSchemaV1
>;
export type RestoreWorkshopPackageCommandV1 = z.infer<
  typeof restoreWorkshopPackageCommandSchemaV1
>;
export type WorkshopPackageModerationStateV1 = z.infer<
  typeof workshopPackageModerationStateSchemaV1
>;
export type WorkshopPackageModerationMutationV1 = z.infer<
  typeof workshopPackageModerationMutationSchemaV1
>;
export type WorkshopPackageModerationHttpMutationV1 = z.infer<
  typeof workshopPackageModerationHttpMutationSchemaV1
>;
export type WorkshopModerationAuditDataV1 = z.infer<
  typeof workshopModerationAuditDataSchemaV1
>;
export type WorkshopModerationErrorCode = z.infer<
  typeof workshopModerationErrorCodeSchema
>;

export class WorkshopModerationError extends Error {
  constructor(
    readonly code: WorkshopModerationErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'WorkshopModerationError';
  }
}
