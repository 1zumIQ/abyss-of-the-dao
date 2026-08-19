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

/** Historical shared protocol version. New lineages must not reuse this value. */
export const WorkshopModerationProtocolSchemaVersion = 1 as const;
export const WorkshopPackageAvailabilityCommandSchemaVersion = 2 as const;
export const WorkshopPackageModerationHttpSchemaVersion = 2 as const;
export const WorkshopModerationAuditSchemaVersion = 2 as const;
export const WORKSHOP_MODERATION_REASON_MAX_LENGTH = 1_000;

export const workshopModerationPackageRecordIdSchema = z.uuidv7();
export const workshopModerationMutationIdSchema = z.uuidv7();
export const workshopModerationAuditEventIdSchema = z.uuidv7();
export const workshopModerationPackageIdSchema = z.union([
  dlcPackageSchemaV1.shape.id,
  modPackageSchemaV1.shape.id,
]);
export const workshopPackageAvailabilitySchema = z.enum([
  'available',
  'withdrawn',
]);
export const workshopPackageAvailabilityRevisionSchema = z.number()
  .int()
  .nonnegative()
  .safe();
export const workshopPackageAvailabilityUpdatedAtSchema = z.iso.datetime({
  offset: true,
});
export const workshopModerationReasonSchema = normalizedTextSchema
  .min(1)
  .max(WORKSHOP_MODERATION_REASON_MAX_LENGTH)
  .refine((value) => value === value.trim(), {
    message: 'Moderation reason must not have surrounding whitespace',
  });

const currentCommandDataShape = {
  mutationId: workshopModerationMutationIdSchema,
  packageRecordId: workshopModerationPackageRecordIdSchema,
  expectedAvailabilityRevision: workshopPackageAvailabilityRevisionSchema,
  expectedAvailabilityUpdatedAt: workshopPackageAvailabilityUpdatedAtSchema,
  reason: workshopModerationReasonSchema,
} as const;

export const softDeleteWorkshopPackageCommandDataSchemaV2 = z.object({
  ...currentCommandDataShape,
  expectedAvailability: z.literal('available'),
});

export const restoreWorkshopPackageCommandDataSchemaV2 = z.object({
  ...currentCommandDataShape,
  expectedAvailability: z.literal('withdrawn'),
});

export const softDeleteWorkshopPackageCommandSchemaV2 = createEnvelopeSchema(
  WorkshopPackageAvailabilityCommandSchemaVersion,
  softDeleteWorkshopPackageCommandDataSchemaV2,
);

export const restoreWorkshopPackageCommandSchemaV2 = createEnvelopeSchema(
  WorkshopPackageAvailabilityCommandSchemaVersion,
  restoreWorkshopPackageCommandDataSchemaV2,
);

export const softDeleteWorkshopPackageCommandCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopPackageAvailabilityCommandSchemaVersion,
  dataSchema: softDeleteWorkshopPackageCommandDataSchemaV2,
  persistedSchema: softDeleteWorkshopPackageCommandSchemaV2,
  migrate: (persisted) => persisted.data,
});

export const restoreWorkshopPackageCommandCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopPackageAvailabilityCommandSchemaVersion,
  dataSchema: restoreWorkshopPackageCommandDataSchemaV2,
  persistedSchema: restoreWorkshopPackageCommandSchemaV2,
  migrate: (persisted) => persisted.data,
});

type AvailabilityState = Readonly<{
  availability: 'available' | 'withdrawn';
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  deletedAt: string | null;
  updatedAt: string;
}>;

type AvailabilityStateIssue = Readonly<{
  path: string[];
  message: string;
}>;

function representsSameInstant(left: string, right: string): boolean {
  return Date.parse(left) === Date.parse(right);
}

function collectAvailabilityStateIssues(
  state: AvailabilityState,
): readonly AvailabilityStateIssue[] {
  const issues: AvailabilityStateIssue[] = [];
  const withdrawn = state.availability === 'withdrawn';
  if (withdrawn !== (state.deletedAt !== null)) {
    issues.push({
      path: ['availability'],
      message: 'Workshop package availability and deletion state must agree',
    });
  }
  if ((state.availabilityRevision % 2 === 0) !== !withdrawn) {
    issues.push({
      path: ['availabilityRevision'],
      message: 'Available package revisions must be even and withdrawn revisions odd',
    });
  }
  if (
    state.deletedAt !== null
    && !representsSameInstant(state.deletedAt, state.availabilityUpdatedAt)
  ) {
    issues.push({
      path: ['deletedAt'],
      message: 'Withdrawal time must match the availability transition time',
    });
  }
  if (Date.parse(state.updatedAt) < Date.parse(state.availabilityUpdatedAt)) {
    issues.push({
      path: ['updatedAt'],
      message: 'Package update time cannot predate its availability transition',
    });
  }
  return issues;
}

function addAvailabilityStateIssues(
  state: AvailabilityState,
  context: z.core.$RefinementCtx<AvailabilityState>,
): void {
  for (const issue of collectAvailabilityStateIssues(state)) {
    context.addIssue({ code: 'custom', ...issue });
  }
}

export const workshopPackageModerationStateSchemaV2 = z.object({
  packageRecordId: workshopModerationPackageRecordIdSchema,
  packageId: workshopModerationPackageIdSchema,
  availability: workshopPackageAvailabilitySchema,
  availabilityRevision: workshopPackageAvailabilityRevisionSchema,
  availabilityUpdatedAt: workshopPackageAvailabilityUpdatedAtSchema,
  deletedAt: z.iso.datetime({ offset: true }).nullable(),
  deletedByProfileId: workshopProfileIdSchema.nullable(),
  updatedAt: z.iso.datetime({ offset: true }),
}).superRefine((state, context) => {
  addAvailabilityStateIssues(state, context);
  if (
    (state.availability === 'withdrawn')
    !== (state.deletedByProfileId !== null)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['deletedByProfileId'],
      message: 'Workshop package availability and deletion actor must agree',
    });
  }
});

export const workshopPackageModerationMutationSchemaV2 = z.object({
  sourceCommandSchemaVersion: z.literal(2),
  mutationId: workshopModerationMutationIdSchema,
  changed: z.boolean(),
  state: workshopPackageModerationStateSchemaV2,
});

export const workshopPackageModerationHttpStateSchemaV2 = z.object({
  packageRecordId: workshopModerationPackageRecordIdSchema,
  packageId: workshopModerationPackageIdSchema,
  availability: workshopPackageAvailabilitySchema,
  availabilityRevision: workshopPackageAvailabilityRevisionSchema,
  availabilityUpdatedAt: workshopPackageAvailabilityUpdatedAtSchema,
  deletedAt: z.iso.datetime({ offset: true }).nullable(),
  updatedAt: z.iso.datetime({ offset: true }),
}).superRefine((state, context) => {
  addAvailabilityStateIssues(state, context);
});

export const workshopPackageModerationHttpMutationSchemaV2 = z.object({
  sourceCommandSchemaVersion: z.literal(2),
  mutationId: workshopModerationMutationIdSchema,
  changed: z.boolean(),
  state: workshopPackageModerationHttpStateSchemaV2,
});

export const workshopPackageModerationHttpResponseSchemaV2 = createEnvelopeSchema(
  WorkshopPackageModerationHttpSchemaVersion,
  workshopPackageModerationHttpMutationSchemaV2,
);

const currentWorkshopPackageModerationHttpReadDataSchema = z.object({
  sourceResponseSchemaVersion: z.literal(2),
  ...workshopPackageModerationHttpMutationSchemaV2.shape,
});

export const workshopPackageModerationHttpReadDataSchema =
  currentWorkshopPackageModerationHttpReadDataSchema;

const workshopPackageModerationHttpResponseReader = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopPackageModerationHttpSchemaVersion,
  dataSchema: workshopPackageModerationHttpReadDataSchema,
  persistedSchema: workshopPackageModerationHttpResponseSchemaV2,
  migrate: (persisted) => ({
    sourceResponseSchemaVersion: 2 as const,
    ...persisted.data,
  }),
});

const workshopPackageModerationHttpResponseWriter = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopPackageModerationHttpSchemaVersion,
  dataSchema: workshopPackageModerationHttpMutationSchemaV2,
  persistedSchema: workshopPackageModerationHttpResponseSchemaV2,
  migrate: (persisted) => persisted.data,
});

export const workshopPackageModerationHttpResponseCodec = Object.freeze({
  ...workshopPackageModerationHttpResponseReader,
  currentSchema: workshopPackageModerationHttpResponseWriter.currentSchema,
  encode: workshopPackageModerationHttpResponseWriter.encode,
  encodeJson: workshopPackageModerationHttpResponseWriter.encodeJson,
});

export function projectWorkshopPackageModerationHttpMutation(
  mutation: WorkshopPackageModerationMutationV2,
): WorkshopPackageModerationHttpMutationV2 {
  return workshopPackageModerationHttpMutationSchemaV2.parse({
    sourceCommandSchemaVersion: mutation.sourceCommandSchemaVersion,
    mutationId: mutation.mutationId,
    changed: mutation.changed,
    state: {
      packageRecordId: mutation.state.packageRecordId,
      packageId: mutation.state.packageId,
      availability: mutation.state.availability,
      availabilityRevision: mutation.state.availabilityRevision,
      availabilityUpdatedAt: mutation.state.availabilityUpdatedAt,
      deletedAt: mutation.state.deletedAt,
      updatedAt: mutation.state.updatedAt,
    },
  });
}

const workshopModerationAuditStateSchemaV2 = z.object({
  availability: workshopPackageAvailabilitySchema,
  availabilityRevision: workshopPackageAvailabilityRevisionSchema,
  availabilityUpdatedAt: workshopPackageAvailabilityUpdatedAtSchema,
  deletedAt: z.iso.datetime({ offset: true }).nullable(),
  deletedByProfileId: workshopProfileIdSchema.nullable(),
  updatedAt: z.iso.datetime({ offset: true }),
}).superRefine((state, context) => {
  addAvailabilityStateIssues(state, context);
  if (
    (state.availability === 'withdrawn')
    !== (state.deletedByProfileId !== null)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['deletedByProfileId'],
      message: 'Audit availability and deletion actor must agree',
    });
  }
});

export const workshopModerationCommandLineageSchemaV2 = z.object({
  sourceCommandSchemaVersion: z.literal(2),
  mutationId: workshopModerationMutationIdSchema,
  expectedAvailability: workshopPackageAvailabilitySchema,
  expectedAvailabilityRevision: workshopPackageAvailabilityRevisionSchema,
  expectedAvailabilityUpdatedAt: workshopPackageAvailabilityUpdatedAtSchema,
});

export const workshopModerationAuditDataSchemaV2 = z.object({
  sourceAuditSchemaVersion: z.literal(2),
  eventId: workshopModerationAuditEventIdSchema,
  action: z.enum(['soft_delete', 'restore']),
  commandLineage: workshopModerationCommandLineageSchemaV2,
  actor: z.object({
    profileId: workshopProfileIdSchema,
  }),
  target: z.object({
    packageRecordId: workshopModerationPackageRecordIdSchema,
    packageId: workshopModerationPackageIdSchema,
  }),
  before: workshopModerationAuditStateSchemaV2,
  after: workshopModerationAuditStateSchemaV2,
  reason: workshopModerationReasonSchema,
}).superRefine((data, context) => {
  const expectedBefore = data.action === 'soft_delete' ? 'available' : 'withdrawn';
  const expectedAfter = data.action === 'soft_delete' ? 'withdrawn' : 'available';
  if (
    data.before.availability !== expectedBefore
    || data.after.availability !== expectedAfter
  ) {
    context.addIssue({
      code: 'custom',
      path: ['action'],
      message: 'Moderation audit direction must match its availability transition',
    });
  }
  if (data.before.availabilityRevision === Number.MAX_SAFE_INTEGER) {
    context.addIssue({
      code: 'custom',
      path: ['before', 'availabilityRevision'],
      message: 'Availability revision has no safe successor',
    });
  } else if (
    data.after.availabilityRevision !== data.before.availabilityRevision + 1
  ) {
    context.addIssue({
      code: 'custom',
      path: ['after', 'availabilityRevision'],
      message: 'Availability revision must advance exactly once',
    });
  }
  if (
    Date.parse(data.after.availabilityUpdatedAt)
    <= Date.parse(data.before.availabilityUpdatedAt)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['after', 'availabilityUpdatedAt'],
      message: 'Availability transition time cannot move backwards',
    });
  }
  if (!representsSameInstant(
    data.after.updatedAt,
    data.after.availabilityUpdatedAt,
  )) {
    context.addIssue({
      code: 'custom',
      path: ['after', 'updatedAt'],
      message: 'Moderation audit update time must match the availability transition',
    });
  }
  if (
    data.action === 'soft_delete'
    && data.after.deletedByProfileId !== data.actor.profileId
  ) {
    context.addIssue({
      code: 'custom',
      path: ['after', 'deletedByProfileId'],
      message: 'Soft-delete audit actor must own the resulting deletion state',
    });
  }

  if (data.eventId !== data.commandLineage.mutationId) {
    context.addIssue({
      code: 'custom',
      path: ['eventId'],
      message: 'V2 audit event ID must equal its command mutation ID',
    });
  }
  if (
    data.commandLineage.expectedAvailability !== data.before.availability
    || data.commandLineage.expectedAvailabilityRevision
      !== data.before.availabilityRevision
    || !representsSameInstant(
      data.commandLineage.expectedAvailabilityUpdatedAt,
      data.before.availabilityUpdatedAt,
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: ['commandLineage'],
      message: 'V2 command preconditions must match the audited before state',
    });
  }
});

export const workshopModerationAuditEnvelopeSchemaV2 = createEnvelopeSchema(
  WorkshopModerationAuditSchemaVersion,
  workshopModerationAuditDataSchemaV2,
);

export const workshopModerationAuditCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopModerationAuditSchemaVersion,
  dataSchema: workshopModerationAuditDataSchemaV2,
  persistedSchema: workshopModerationAuditEnvelopeSchemaV2,
  migrate: (persisted) => persisted.data,
});

export const workshopModerationErrorCodeSchema = z.enum([
  'PACKAGE_NOT_FOUND',
  'PACKAGE_STATE_CONFLICT',
  'MUTATION_ID_CONFLICT',
  'MODERATION_DATA_INTEGRITY_FAILED',
]);

export type SoftDeleteWorkshopPackageCommandDataV2 = z.infer<
  typeof softDeleteWorkshopPackageCommandDataSchemaV2
>;
export type RestoreWorkshopPackageCommandDataV2 = z.infer<
  typeof restoreWorkshopPackageCommandDataSchemaV2
>;
export type SoftDeleteWorkshopPackageCommandV2 = z.infer<
  typeof softDeleteWorkshopPackageCommandSchemaV2
>;
export type RestoreWorkshopPackageCommandV2 = z.infer<
  typeof restoreWorkshopPackageCommandSchemaV2
>;
export type WorkshopPackageModerationStateV2 = z.infer<
  typeof workshopPackageModerationStateSchemaV2
>;
export type WorkshopPackageModerationMutationV2 = z.infer<
  typeof workshopPackageModerationMutationSchemaV2
>;
export type WorkshopPackageModerationHttpMutationV2 = z.infer<
  typeof workshopPackageModerationHttpMutationSchemaV2
>;
export type WorkshopPackageModerationHttpReadData = z.infer<
  typeof workshopPackageModerationHttpReadDataSchema
>;
export type WorkshopModerationAuditDataV2 = z.infer<
  typeof workshopModerationAuditDataSchemaV2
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
