import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import { normalizedTextSchema } from '@daoyuan/schema/text';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import {
  isAvailableRevision,
  workshopPackageAvailabilityRevisionSchema,
  workshopPackageAvailabilitySchema,
  workshopPackageAvailabilityUpdatedAtSchema,
  workshopProfileIdSchema,
} from '@daoyuan/workshop-governance/identity/domain';

export const WorkshopModerationHttpErrorSchemaVersion = 1 as const;
const WorkshopPackageAvailabilityCommandSchemaVersion = 1 as const;
const WorkshopPackageModerationHttpSchemaVersion = 1 as const;
const WorkshopModerationAuditSchemaVersion = 1 as const;
export const WORKSHOP_MODERATION_REASON_MAX_LENGTH = 1_000;

export const workshopModerationPackageRecordIdSchema = z.uuidv7();
export const workshopModerationMutationIdSchema = z.uuidv7();
const workshopModerationAuditEventIdSchema = z.uuidv7();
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

const softDeleteWorkshopPackageCommandDataSchemaV1 = z.object({
  ...currentCommandDataShape,
  expectedAvailability: z.literal('available'),
});

const restoreWorkshopPackageCommandDataSchemaV1 = z.object({
  ...currentCommandDataShape,
  expectedAvailability: z.literal('withdrawn'),
});

export const softDeleteWorkshopPackageCommandSchemaV1 = createEnvelopeSchema(
  WorkshopPackageAvailabilityCommandSchemaVersion,
  softDeleteWorkshopPackageCommandDataSchemaV1,
);

export const restoreWorkshopPackageCommandSchemaV1 = createEnvelopeSchema(
  WorkshopPackageAvailabilityCommandSchemaVersion,
  restoreWorkshopPackageCommandDataSchemaV1,
);

export const softDeleteWorkshopPackageCommandCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopPackageAvailabilityCommandSchemaVersion,
  dataSchema: softDeleteWorkshopPackageCommandDataSchemaV1,
});

export const restoreWorkshopPackageCommandCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopPackageAvailabilityCommandSchemaVersion,
  dataSchema: restoreWorkshopPackageCommandDataSchemaV1,
});

const packageAvailabilityShape = {
  availability: workshopPackageAvailabilitySchema,
  availabilityRevision: workshopPackageAvailabilityRevisionSchema,
  availabilityUpdatedAt: workshopPackageAvailabilityUpdatedAtSchema,
  deletedAt: z.iso.datetime({ offset: true }).nullable(),
  updatedAt: z.iso.datetime({ offset: true }),
} as const;

type AvailabilityState = Readonly<z.infer<z.ZodObject<typeof packageAvailabilityShape>>>;

type AvailabilityStateIssue = Readonly<{
  path: string[];
  message: string;
}>;

/** Availability tokens name instants: one may be written with another offset or precision. */
export function representsSameInstant(left: string, right: string): boolean {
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
  if (isAvailableRevision(state.availabilityRevision) === withdrawn) {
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

export const workshopPackageModerationStateSchemaV1 = z.object({
  packageRecordId: workshopModerationPackageRecordIdSchema,
  packageId: packageIdSchemaV1,
  ...packageAvailabilityShape,
  deletedByProfileId: workshopProfileIdSchema.nullable(),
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

export const workshopPackageModerationMutationSchemaV1 = z.object({
  sourceCommandSchemaVersion: z.literal(1),
  mutationId: workshopModerationMutationIdSchema,
  changed: z.boolean(),
  state: workshopPackageModerationStateSchemaV1,
});

const workshopPackageModerationHttpStateSchemaV1 = z.object({
  packageRecordId: workshopModerationPackageRecordIdSchema,
  packageId: packageIdSchemaV1,
  ...packageAvailabilityShape,
}).superRefine((state, context) => {
  addAvailabilityStateIssues(state, context);
});

const workshopPackageModerationHttpMutationSchemaV1 = z.object({
  sourceCommandSchemaVersion: z.literal(1),
  mutationId: workshopModerationMutationIdSchema,
  changed: z.boolean(),
  state: workshopPackageModerationHttpStateSchemaV1,
});

export const workshopPackageModerationHttpResponseCodec =
  createCurrentVersionedEnvelopeCodec({
    schemaVersion: WorkshopPackageModerationHttpSchemaVersion,
    dataSchema: workshopPackageModerationHttpMutationSchemaV1,
  });

/** The response state's schema has no operator profile, so parsing drops it. */
export function projectWorkshopPackageModerationHttpMutation(
  mutation: WorkshopPackageModerationMutationV1,
): WorkshopPackageModerationHttpMutationV1 {
  return workshopPackageModerationHttpMutationSchemaV1.parse(mutation);
}

const workshopModerationAuditStateSchemaV1 = z.object({
  ...packageAvailabilityShape,
  deletedByProfileId: workshopProfileIdSchema.nullable(),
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

const workshopModerationCommandLineageSchemaV1 = z.object({
  sourceCommandSchemaVersion: z.literal(1),
  mutationId: workshopModerationMutationIdSchema,
  expectedAvailability: workshopPackageAvailabilitySchema,
  expectedAvailabilityRevision: workshopPackageAvailabilityRevisionSchema,
  expectedAvailabilityUpdatedAt: workshopPackageAvailabilityUpdatedAtSchema,
});

export const workshopModerationAuditDataSchemaV1 = z.object({
  sourceAuditSchemaVersion: z.literal(1),
  eventId: workshopModerationAuditEventIdSchema,
  action: z.enum(['soft_delete', 'restore']),
  commandLineage: workshopModerationCommandLineageSchemaV1,
  actor: z.object({
    profileId: workshopProfileIdSchema,
  }),
  target: z.object({
    packageRecordId: workshopModerationPackageRecordIdSchema,
    packageId: packageIdSchemaV1,
  }),
  before: workshopModerationAuditStateSchemaV1,
  after: workshopModerationAuditStateSchemaV1,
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
      message: 'Audit event ID must equal its command mutation ID',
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
      message: 'Command preconditions must match the audited before state',
    });
  }
});

export const workshopModerationAuditCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopModerationAuditSchemaVersion,
  dataSchema: workshopModerationAuditDataSchemaV1,
});

export const workshopModerationErrorCodeSchema = z.enum([
  'PACKAGE_NOT_FOUND',
  'PACKAGE_STATE_CONFLICT',
  'MUTATION_ID_CONFLICT',
  'MODERATION_DATA_INTEGRITY_FAILED',
]);

export type SoftDeleteWorkshopPackageCommandDataV1 = z.infer<
  typeof softDeleteWorkshopPackageCommandDataSchemaV1
>;
export type RestoreWorkshopPackageCommandDataV1 = z.infer<
  typeof restoreWorkshopPackageCommandDataSchemaV1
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
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopModerationError';
  }
}
