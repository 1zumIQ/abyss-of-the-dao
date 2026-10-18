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

export const workshopModerationExpectedDeletedAtSchema = z.iso
  .datetime({ offset: true })
  .nullable();
export const workshopModerationExpectedUpdatedAtSchema = z.iso.datetime({ offset: true });

const legacyCommandDataShape = {
  packageRecordId: workshopModerationPackageRecordIdSchema,
  expectedDeletedAt: workshopModerationExpectedDeletedAtSchema,
  expectedUpdatedAt: workshopModerationExpectedUpdatedAtSchema,
  reason: workshopModerationReasonSchema,
} as const;

export const softDeleteWorkshopPackageCommandSchemaV1 = createEnvelopeSchema(
  WorkshopModerationProtocolSchemaVersion,
  z.object(legacyCommandDataShape),
);

export const restoreWorkshopPackageCommandSchemaV1 = createEnvelopeSchema(
  WorkshopModerationProtocolSchemaVersion,
  z.object(legacyCommandDataShape),
);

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

const legacySoftDeleteCommandReadDataSchema = z.object({
  sourceCommandSchemaVersion: z.literal(1),
  mutationId: z.null(),
  ...legacyCommandDataShape,
});

const legacyRestoreCommandReadDataSchema = legacySoftDeleteCommandReadDataSchema;

const currentSoftDeleteCommandReadDataSchema = z.object({
  sourceCommandSchemaVersion: z.literal(2),
  ...softDeleteWorkshopPackageCommandDataSchemaV2.shape,
});

const currentRestoreCommandReadDataSchema = z.object({
  sourceCommandSchemaVersion: z.literal(2),
  ...restoreWorkshopPackageCommandDataSchemaV2.shape,
});

export const softDeleteWorkshopPackageCommandReadDataSchema =
  z.discriminatedUnion('sourceCommandSchemaVersion', [
    legacySoftDeleteCommandReadDataSchema,
    currentSoftDeleteCommandReadDataSchema,
  ]);

export const restoreWorkshopPackageCommandReadDataSchema =
  z.discriminatedUnion('sourceCommandSchemaVersion', [
    legacyRestoreCommandReadDataSchema,
    currentRestoreCommandReadDataSchema,
  ]);

export const softDeleteWorkshopPackageCommandInputSchema = z.discriminatedUnion(
  'schemaVersion',
  [
    softDeleteWorkshopPackageCommandSchemaV1,
    softDeleteWorkshopPackageCommandSchemaV2,
  ],
);

export const restoreWorkshopPackageCommandInputSchema = z.discriminatedUnion(
  'schemaVersion',
  [
    restoreWorkshopPackageCommandSchemaV1,
    restoreWorkshopPackageCommandSchemaV2,
  ],
);

const softDeleteWorkshopPackageCommandReadCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: WorkshopPackageAvailabilityCommandSchemaVersion,
    dataSchema: softDeleteWorkshopPackageCommandReadDataSchema,
    persistedSchema: softDeleteWorkshopPackageCommandInputSchema,
    migrate: (persisted) => persisted.schemaVersion === 1
      ? {
          sourceCommandSchemaVersion: 1 as const,
          mutationId: null,
          ...persisted.data,
        }
      : {
          sourceCommandSchemaVersion: 2 as const,
          ...persisted.data,
        },
  });

const restoreWorkshopPackageCommandReadCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: WorkshopPackageAvailabilityCommandSchemaVersion,
    dataSchema: restoreWorkshopPackageCommandReadDataSchema,
    persistedSchema: restoreWorkshopPackageCommandInputSchema,
    migrate: (persisted) => persisted.schemaVersion === 1
      ? {
          sourceCommandSchemaVersion: 1 as const,
          mutationId: null,
          ...persisted.data,
        }
      : {
          sourceCommandSchemaVersion: 2 as const,
          ...persisted.data,
        },
  });

/** Historical/current decoder without legacy-capable writer methods. */
export const softDeleteWorkshopPackageCommandReader = Object.freeze({
  codecKind: softDeleteWorkshopPackageCommandReadCodec.codecKind,
  schemaVersion: softDeleteWorkshopPackageCommandReadCodec.schemaVersion,
  persistedSchema: softDeleteWorkshopPackageCommandReadCodec.persistedSchema,
  decodedSchema: softDeleteWorkshopPackageCommandReadCodec.decodedSchema,
  decode: softDeleteWorkshopPackageCommandReadCodec.decode,
  safeDecode: softDeleteWorkshopPackageCommandReadCodec.safeDecode,
  decodeJson: softDeleteWorkshopPackageCommandReadCodec.decodeJson,
  safeDecodeJson: softDeleteWorkshopPackageCommandReadCodec.safeDecodeJson,
});

/** Historical/current decoder without legacy-capable writer methods. */
export const restoreWorkshopPackageCommandReader = Object.freeze({
  codecKind: restoreWorkshopPackageCommandReadCodec.codecKind,
  schemaVersion: restoreWorkshopPackageCommandReadCodec.schemaVersion,
  persistedSchema: restoreWorkshopPackageCommandReadCodec.persistedSchema,
  decodedSchema: restoreWorkshopPackageCommandReadCodec.decodedSchema,
  decode: restoreWorkshopPackageCommandReadCodec.decode,
  safeDecode: restoreWorkshopPackageCommandReadCodec.safeDecode,
  decodeJson: restoreWorkshopPackageCommandReadCodec.decodeJson,
  safeDecodeJson: restoreWorkshopPackageCommandReadCodec.safeDecodeJson,
});

const softDeleteWorkshopPackageCommandWriter = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopPackageAvailabilityCommandSchemaVersion,
  dataSchema: softDeleteWorkshopPackageCommandDataSchemaV2,
  persistedSchema: softDeleteWorkshopPackageCommandSchemaV2,
  migrate: (persisted) => persisted.data,
});

const restoreWorkshopPackageCommandWriter = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopPackageAvailabilityCommandSchemaVersion,
  dataSchema: restoreWorkshopPackageCommandDataSchemaV2,
  persistedSchema: restoreWorkshopPackageCommandSchemaV2,
  migrate: (persisted) => persisted.data,
});

/** V1/V2 reader with V2-only writer methods. */
export const softDeleteWorkshopPackageCommandCodec = Object.freeze({
  ...softDeleteWorkshopPackageCommandReadCodec,
  currentSchema: softDeleteWorkshopPackageCommandWriter.currentSchema,
  encode: softDeleteWorkshopPackageCommandWriter.encode,
  encodeJson: softDeleteWorkshopPackageCommandWriter.encodeJson,
});

/** V1/V2 reader with V2-only writer methods. */
export const restoreWorkshopPackageCommandCodec = Object.freeze({
  ...restoreWorkshopPackageCommandReadCodec,
  currentSchema: restoreWorkshopPackageCommandWriter.currentSchema,
  encode: restoreWorkshopPackageCommandWriter.encode,
  encodeJson: restoreWorkshopPackageCommandWriter.encodeJson,
});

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

function representsSameNullableInstant(
  left: string | null,
  right: string | null,
): boolean {
  return left === null || right === null
    ? left === right
    : representsSameInstant(left, right);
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

export const workshopPackageModerationMutationSchemaV1 = z.object({
  value: workshopPackageModerationStateSchemaV1,
  changed: z.boolean(),
});

const legacyWorkshopPackageModerationMutationSchemaV2 = z.object({
  sourceCommandSchemaVersion: z.literal(1),
  mutationId: z.null(),
  changed: z.boolean(),
  state: workshopPackageModerationStateSchemaV2,
});

const currentWorkshopPackageModerationMutationSchemaV2 = z.object({
  sourceCommandSchemaVersion: z.literal(2),
  mutationId: workshopModerationMutationIdSchema,
  changed: z.boolean(),
  state: workshopPackageModerationStateSchemaV2,
});

export const workshopPackageModerationMutationSchemaV2 = z.discriminatedUnion(
  'sourceCommandSchemaVersion',
  [
    legacyWorkshopPackageModerationMutationSchemaV2,
    currentWorkshopPackageModerationMutationSchemaV2,
  ],
);

export const workshopPackageModerationHttpStateSchemaV1 = z.object({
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

const legacyCommandHttpMutationDataSchemaV2 = z.object({
  sourceCommandSchemaVersion: z.literal(1),
  mutationId: z.null(),
  changed: z.boolean(),
  state: workshopPackageModerationHttpStateSchemaV2,
});

const currentCommandHttpMutationDataSchemaV2 = z.object({
  sourceCommandSchemaVersion: z.literal(2),
  mutationId: workshopModerationMutationIdSchema,
  changed: z.boolean(),
  state: workshopPackageModerationHttpStateSchemaV2,
});

export const workshopPackageModerationHttpMutationSchemaV2 =
  z.discriminatedUnion('sourceCommandSchemaVersion', [
    legacyCommandHttpMutationDataSchemaV2,
    currentCommandHttpMutationDataSchemaV2,
  ]);

export const workshopPackageModerationHttpResponseSchemaV2 = createEnvelopeSchema(
  WorkshopPackageModerationHttpSchemaVersion,
  workshopPackageModerationHttpMutationSchemaV2,
);

const legacyWorkshopPackageModerationHttpReadDataSchema = z.object({
  sourceResponseSchemaVersion: z.literal(1),
  sourceCommandSchemaVersion: z.null(),
  mutationId: z.null(),
  changed: z.boolean(),
  state: z.object({
    packageRecordId: workshopModerationPackageRecordIdSchema,
    packageId: workshopModerationPackageIdSchema,
    availability: workshopPackageAvailabilitySchema,
    availabilityRevision: z.null(),
    availabilityUpdatedAt: z.null(),
    deletedAt: z.iso.datetime({ offset: true }).nullable(),
    updatedAt: z.iso.datetime({ offset: true }),
  }),
});

const currentWorkshopPackageModerationHttpReadDataSchema = z.object({
  sourceResponseSchemaVersion: z.literal(2),
  ...workshopPackageModerationHttpMutationSchemaV2.options[0].shape,
}).or(z.object({
  sourceResponseSchemaVersion: z.literal(2),
  ...workshopPackageModerationHttpMutationSchemaV2.options[1].shape,
}));

export const workshopPackageModerationHttpReadDataSchema = z.union([
  legacyWorkshopPackageModerationHttpReadDataSchema,
  currentWorkshopPackageModerationHttpReadDataSchema,
]);

const workshopPackageModerationHttpResponseReader = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopPackageModerationHttpSchemaVersion,
  dataSchema: workshopPackageModerationHttpReadDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    workshopPackageModerationHttpResponseSchemaV1,
    workshopPackageModerationHttpResponseSchemaV2,
  ]),
  migrate: (persisted) => persisted.schemaVersion === 1
    ? {
        sourceResponseSchemaVersion: 1 as const,
        sourceCommandSchemaVersion: null,
        mutationId: null,
        changed: persisted.data.changed,
        state: {
          packageRecordId: persisted.data.value.packageRecordId,
          packageId: persisted.data.value.packageId,
          availability: persisted.data.value.deletedAt === null
            ? 'available' as const
            : 'withdrawn' as const,
          availabilityRevision: null,
          availabilityUpdatedAt: null,
          deletedAt: persisted.data.value.deletedAt,
          updatedAt: persisted.data.value.updatedAt,
        },
      }
    : {
        sourceResponseSchemaVersion: 2 as const,
        ...persisted.data,
      },
});

const workshopPackageModerationHttpResponseWriter = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopPackageModerationHttpSchemaVersion,
  dataSchema: workshopPackageModerationHttpMutationSchemaV2,
  persistedSchema: workshopPackageModerationHttpResponseSchemaV2,
  migrate: (persisted) => persisted.data,
});

/** V1/V2 response reader with V2-only writer methods. */
export const workshopPackageModerationHttpResponseCodec = Object.freeze({
  ...workshopPackageModerationHttpResponseReader,
  currentSchema: workshopPackageModerationHttpResponseWriter.currentSchema,
  encode: workshopPackageModerationHttpResponseWriter.encode,
  encodeJson: workshopPackageModerationHttpResponseWriter.encodeJson,
});

export function projectWorkshopPackageModerationHttpMutationV1(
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

const workshopModerationAuditStateSchemaV1 = z.object({
  deletedAt: z.iso.datetime({ offset: true }).nullable(),
  deletedByProfileId: workshopProfileIdSchema.nullable(),
});

export const workshopModerationAuditDataSchemaV1 = z.object({
  action: z.enum(['soft_delete', 'restore']),
  actor: z.object({
    profileId: workshopProfileIdSchema,
  }),
  target: z.object({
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
  WorkshopModerationProtocolSchemaVersion,
  workshopModerationAuditDataSchemaV1,
);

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

export const workshopModerationLegacyCommandLineageSchemaV2 = z.object({
  sourceCommandSchemaVersion: z.literal(1),
  expectedDeletedAt: workshopModerationExpectedDeletedAtSchema,
  expectedUpdatedAt: workshopModerationExpectedUpdatedAtSchema,
});

export const workshopModerationCurrentCommandLineageSchemaV2 = z.object({
  sourceCommandSchemaVersion: z.literal(2),
  mutationId: workshopModerationMutationIdSchema,
  expectedAvailability: workshopPackageAvailabilitySchema,
  expectedAvailabilityRevision: workshopPackageAvailabilityRevisionSchema,
  expectedAvailabilityUpdatedAt: workshopPackageAvailabilityUpdatedAtSchema,
});

export const workshopModerationCommandLineageSchemaV2 = z.discriminatedUnion(
  'sourceCommandSchemaVersion',
  [
    workshopModerationLegacyCommandLineageSchemaV2,
    workshopModerationCurrentCommandLineageSchemaV2,
  ],
);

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

  if (data.commandLineage.sourceCommandSchemaVersion === 1) {
    if (
      !representsSameNullableInstant(
        data.commandLineage.expectedDeletedAt,
        data.before.deletedAt,
      )
      || !representsSameInstant(
        data.commandLineage.expectedUpdatedAt,
        data.before.updatedAt,
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['commandLineage'],
        message: 'Legacy command preconditions must match the audited before state',
      });
    }
    return;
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

const legacyNullCommandLineageSchema = z.object({
  sourceCommandSchemaVersion: z.null(),
  mutationId: z.null(),
  expectedDeletedAt: z.null(),
  expectedUpdatedAt: z.null(),
  expectedAvailability: z.null(),
  expectedAvailabilityRevision: z.null(),
  expectedAvailabilityUpdatedAt: z.null(),
});

const legacyModerationAuditReadStateSchema = z.object({
  availability: workshopPackageAvailabilitySchema,
  availabilityRevision: z.null(),
  availabilityUpdatedAt: z.null(),
  deletedAt: z.iso.datetime({ offset: true }).nullable(),
  deletedByProfileId: workshopProfileIdSchema.nullable(),
  updatedAt: z.null(),
});

export const legacyWorkshopModerationAuditReadDataSchema = z.object({
  sourceAuditSchemaVersion: z.literal(1),
  eventId: z.null(),
  action: z.enum(['soft_delete', 'restore']),
  commandLineage: legacyNullCommandLineageSchema,
  actor: z.object({ profileId: workshopProfileIdSchema }),
  target: z.object({
    packageRecordId: workshopModerationPackageRecordIdSchema,
    packageId: workshopModerationPackageIdSchema,
  }),
  before: legacyModerationAuditReadStateSchema,
  after: legacyModerationAuditReadStateSchema,
  reason: workshopModerationReasonSchema,
});

export const workshopModerationAuditReadDataSchema = z.discriminatedUnion(
  'sourceAuditSchemaVersion',
  [
    legacyWorkshopModerationAuditReadDataSchema,
    workshopModerationAuditDataSchemaV2,
  ],
);

const workshopModerationAuditReaderCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopModerationAuditSchemaVersion,
  dataSchema: workshopModerationAuditReadDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    workshopModerationAuditEnvelopeSchemaV1,
    workshopModerationAuditEnvelopeSchemaV2,
  ]),
  migrate: (persisted) => {
    if (persisted.schemaVersion === 2) return persisted.data;
    const legacyState = (state: z.infer<typeof workshopModerationAuditStateSchemaV1>) => ({
      availability: state.deletedAt === null
        ? 'available' as const
        : 'withdrawn' as const,
      availabilityRevision: null,
      availabilityUpdatedAt: null,
      deletedAt: state.deletedAt,
      deletedByProfileId: state.deletedByProfileId,
      updatedAt: null,
    });
    return {
      sourceAuditSchemaVersion: 1 as const,
      eventId: null,
      action: persisted.data.action,
      commandLineage: {
        sourceCommandSchemaVersion: null,
        mutationId: null,
        expectedDeletedAt: null,
        expectedUpdatedAt: null,
        expectedAvailability: null,
        expectedAvailabilityRevision: null,
        expectedAvailabilityUpdatedAt: null,
      },
      actor: persisted.data.actor,
      target: persisted.data.target,
      before: legacyState(persisted.data.before),
      after: legacyState(persisted.data.after),
      reason: persisted.data.reason,
    };
  },
});

/** Historical/current audit decoder without legacy-capable writer methods. */
export const workshopModerationAuditReadCodec = Object.freeze({
  codecKind: workshopModerationAuditReaderCodec.codecKind,
  schemaVersion: workshopModerationAuditReaderCodec.schemaVersion,
  persistedSchema: workshopModerationAuditReaderCodec.persistedSchema,
  decodedSchema: workshopModerationAuditReaderCodec.decodedSchema,
  decode: workshopModerationAuditReaderCodec.decode,
  safeDecode: workshopModerationAuditReaderCodec.safeDecode,
  decodeJson: workshopModerationAuditReaderCodec.decodeJson,
  safeDecodeJson: workshopModerationAuditReaderCodec.safeDecodeJson,
});

const workshopModerationAuditWriterCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopModerationAuditSchemaVersion,
  dataSchema: workshopModerationAuditDataSchemaV2,
  persistedSchema: workshopModerationAuditEnvelopeSchemaV2,
  migrate: (persisted) => persisted.data,
});

/** V1/V2 persisted reader with V2-only writer methods. */
export const workshopModerationAuditCodec = Object.freeze({
  ...workshopModerationAuditReaderCodec,
  currentSchema: workshopModerationAuditWriterCodec.currentSchema,
  encode: workshopModerationAuditWriterCodec.encode,
  encodeJson: workshopModerationAuditWriterCodec.encodeJson,
});

export const workshopModerationErrorCodeSchema = z.enum([
  'PACKAGE_NOT_FOUND',
  'PACKAGE_STATE_CONFLICT',
  'MUTATION_ID_CONFLICT',
  'MODERATION_DATA_INTEGRITY_FAILED',
]);

export type SoftDeleteWorkshopPackageCommandV1 = z.infer<
  typeof softDeleteWorkshopPackageCommandSchemaV1
>;
export type RestoreWorkshopPackageCommandV1 = z.infer<
  typeof restoreWorkshopPackageCommandSchemaV1
>;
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
export type SoftDeleteWorkshopPackageCommandRead = z.infer<
  typeof softDeleteWorkshopPackageCommandReadDataSchema
>;
export type RestoreWorkshopPackageCommandRead = z.infer<
  typeof restoreWorkshopPackageCommandReadDataSchema
>;
export type WorkshopPackageModerationStateV1 = z.infer<
  typeof workshopPackageModerationStateSchemaV1
>;
export type WorkshopPackageModerationStateV2 = z.infer<
  typeof workshopPackageModerationStateSchemaV2
>;
export type WorkshopPackageModerationMutationV1 = z.infer<
  typeof workshopPackageModerationMutationSchemaV1
>;
export type WorkshopPackageModerationMutationV2 = z.infer<
  typeof workshopPackageModerationMutationSchemaV2
>;
export type WorkshopPackageModerationHttpMutationV1 = z.infer<
  typeof workshopPackageModerationHttpMutationSchemaV1
>;
export type WorkshopPackageModerationHttpMutationV2 = z.infer<
  typeof workshopPackageModerationHttpMutationSchemaV2
>;
export type WorkshopPackageModerationHttpReadData = z.infer<
  typeof workshopPackageModerationHttpReadDataSchema
>;
export type WorkshopModerationAuditDataV1 = z.infer<
  typeof workshopModerationAuditDataSchemaV1
>;
export type WorkshopModerationAuditDataV2 = z.infer<
  typeof workshopModerationAuditDataSchemaV2
>;
export type WorkshopModerationAuditReadData = z.infer<
  typeof workshopModerationAuditReadDataSchema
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
