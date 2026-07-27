import {
  createEnvelopeSchema,
  createUnversionedLegacySchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  publicationExecutionFenceSchemaV1,
  type PublicationExecutionFenceV1,
} from './attempt';
import { publicationArtifactIdentitySchemaV1 } from './build';
import { releasePublicationIdSchema } from './release-publication';
import {
  packageReleaseIdSchema,
  publicationAttemptIdSchema,
  publicationFailureSchemaV1,
  publicationObjectIdSchema,
  publicationPreClaimExecutionFailureClassificationSchema,
  publicationWorkflowRunIdSchema,
  PUBLICATION_MAX_ASSET_OBJECTS,
  type PublicationFailureV1,
} from './shared';

export const PublicationWorkflowInputSchemaVersion = 1 as const;
export const PublicationWorkflowClaimedStepInputSchemaVersion = 1 as const;
export const PublicationWorkflowAssetWorkStepInputSchemaVersion = 1 as const;
export const PublicationWorkflowFailureStepInputSchemaVersion = 2 as const;
export const PublicationWorkflowPublishRegistryStepInputSchemaVersion = 1 as const;
export const PublicationWorkflowStepOutputSchemaVersion = 1 as const;
export const PublicationWorkflowFailureRecordStepResultSchemaVersion = 2 as const;
export const PublicationWorkflowResultSchemaVersion = 1 as const;

export const publicationWorkflowInputDataSchemaV1 = z.object({
  releasePublicationId: releasePublicationIdSchema,
  attemptId: publicationAttemptIdSchema,
});

export const publicationWorkflowInputEnvelopeSchemaV1 = createEnvelopeSchema(
  PublicationWorkflowInputSchemaVersion,
  publicationWorkflowInputDataSchemaV1,
);

/**
 * Persisted Workflow inputs are versioned independently from deployment code.
 * Unknown future envelopes fail closed instead of being interpreted as V1.
 */
export const publicationWorkflowInputCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationWorkflowInputSchemaVersion,
  dataSchema: publicationWorkflowInputDataSchemaV1,
  persistedSchema: publicationWorkflowInputEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const publicationWorkflowGenerationSchema = z.number()
  .int()
  .positive()
  .safe();

export const publicationWorkflowClaimedStepInputDataSchemaV1 = z.object({
  ...publicationWorkflowInputDataSchemaV1.shape,
  generation: publicationWorkflowGenerationSchema,
});

export const publicationWorkflowClaimedStepInputEnvelopeSchemaV1 = createEnvelopeSchema(
  PublicationWorkflowClaimedStepInputSchemaVersion,
  publicationWorkflowClaimedStepInputDataSchemaV1,
);

/** Historical V0 steps persisted the address and generation as two arguments. */
export const publicationWorkflowClaimedStepInputLegacyArgumentsSchemaV0 =
  createUnversionedLegacySchema(z.tuple([
    publicationWorkflowInputDataSchemaV1,
    publicationWorkflowGenerationSchema,
  ]));

export const publicationWorkflowClaimedStepInputCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationWorkflowClaimedStepInputSchemaVersion,
  dataSchema: publicationWorkflowClaimedStepInputDataSchemaV1,
  persistedSchema: z.union([
    publicationWorkflowClaimedStepInputEnvelopeSchemaV1,
    publicationWorkflowClaimedStepInputLegacyArgumentsSchemaV0,
  ]),
  migrate: (persisted) => Array.isArray(persisted)
    ? { ...persisted[0], generation: persisted[1] }
    : persisted.data,
});

export const publicationWorkflowAssetWorkStepInputDataSchemaV1 = z.object({
  ...publicationWorkflowClaimedStepInputDataSchemaV1.shape,
  objectId: publicationObjectIdSchema,
});

export const publicationWorkflowAssetWorkStepInputEnvelopeSchemaV1 =
  createEnvelopeSchema(
    PublicationWorkflowAssetWorkStepInputSchemaVersion,
    publicationWorkflowAssetWorkStepInputDataSchemaV1,
  );

export const publicationWorkflowAssetWorkStepInputCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: PublicationWorkflowAssetWorkStepInputSchemaVersion,
    dataSchema: publicationWorkflowAssetWorkStepInputDataSchemaV1,
    persistedSchema: publicationWorkflowAssetWorkStepInputEnvelopeSchemaV1,
    migrate: (persisted) => persisted.data,
  });

/**
 * Core owns the original publication steps. The deprecated finalization phase
 * remains readable while an in-flight V1 Workflow drains, but V2 orchestration
 * never writes it.
 */
export const publicationWorkflowFailurePhaseSchema = z.enum([
  'register_attempt',
  'plan_objects',
  'publish_assets',
  'build_artifact',
  'finalize_publication',
]);

export const publicationWorkflowRegistryFailurePhaseSchema = z.enum([
  'prepare_registry_publication',
  'publish_registry_snapshot',
]);

export const publicationWorkflowOperationPhaseSchema = z.union([
  publicationWorkflowFailurePhaseSchema,
  publicationWorkflowRegistryFailurePhaseSchema,
]);

export const publicationWorkflowFailurePhaseContextSchemaV2 =
  z.discriminatedUnion('owner', [
    z.strictObject({
      owner: z.literal('core'),
      phase: z.union([
        publicationWorkflowFailurePhaseSchema,
        z.literal('legacy_publication'),
      ]),
    }),
    z.strictObject({
      owner: z.literal('registry'),
      phase: publicationWorkflowRegistryFailurePhaseSchema,
      registryRequestId: z.uuidv7().nullable(),
    }),
  ]).superRefine((phase, refinement) => {
    if (
      phase.owner === 'registry'
      && phase.phase === 'publish_registry_snapshot'
      && phase.registryRequestId === null
    ) {
      refinement.addIssue({
        code: 'custom',
        path: ['registryRequestId'],
        message: 'Registry publication requires its frozen request identity',
      });
    }
    if (
      phase.owner === 'registry'
      && phase.phase === 'prepare_registry_publication'
      && phase.registryRequestId !== null
    ) {
      refinement.addIssue({
        code: 'custom',
        path: ['registryRequestId'],
        message: 'Registry preparation has not produced a durable request identity',
      });
    }
  });

/** Historical V1 failure inputs predate Registry publication and are CAS-safe core failures. */
export const publicationWorkflowFailureStepInputDataSchemaV1 = z.object({
  ...publicationWorkflowInputDataSchemaV1.shape,
  generation: publicationWorkflowGenerationSchema.nullable(),
  failure: publicationFailureSchemaV1,
});

export const publicationWorkflowFailureStepInputEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  publicationWorkflowFailureStepInputDataSchemaV1,
);

export const publicationWorkflowFailureStepInputDataSchemaV2 = z.object({
  ...publicationWorkflowInputDataSchemaV1.shape,
  generation: publicationWorkflowGenerationSchema.nullable(),
  phase: publicationWorkflowFailurePhaseContextSchemaV2,
  failure: publicationFailureSchemaV1,
}).superRefine((record, context) => {
  if (
    record.phase.owner === 'core'
    && record.phase.phase === 'register_attempt'
    && record.generation !== null
  ) {
    context.addIssue({
      code: 'custom',
      path: ['generation'],
      message: 'Attempt registration failure must precede the execution claim',
    });
  }
  if (
    (
      record.phase.owner === 'registry'
      || (
        record.phase.owner === 'core'
        && record.phase.phase !== 'register_attempt'
        && record.phase.phase !== 'legacy_publication'
      )
    )
    && record.generation === null
  ) {
    context.addIssue({
      code: 'custom',
      path: ['generation'],
      message: 'Post-claim publication failure requires its execution generation',
    });
  }
});

export const publicationWorkflowFailureStepInputEnvelopeSchemaV2 = createEnvelopeSchema(
  PublicationWorkflowFailureStepInputSchemaVersion,
  publicationWorkflowFailureStepInputDataSchemaV2,
);

/** Historical V0 failure steps persisted address, generation, and failure separately. */
export const publicationWorkflowFailureStepInputLegacyArgumentsSchemaV0 =
  createUnversionedLegacySchema(z.tuple([
    publicationWorkflowInputDataSchemaV1,
    publicationWorkflowGenerationSchema.nullable(),
    publicationFailureSchemaV1,
  ]));

export const publicationWorkflowFailureStepInputCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationWorkflowFailureStepInputSchemaVersion,
  dataSchema: publicationWorkflowFailureStepInputDataSchemaV2,
  persistedSchema: z.union([
    publicationWorkflowFailureStepInputEnvelopeSchemaV2,
    publicationWorkflowFailureStepInputEnvelopeSchemaV1,
    publicationWorkflowFailureStepInputLegacyArgumentsSchemaV0,
  ]),
  migrate: (persisted) => Array.isArray(persisted)
    ? {
        ...persisted[0],
        generation: persisted[1],
        phase: { owner: 'core' as const, phase: 'legacy_publication' as const },
        failure: persisted[2],
      }
    : persisted.schemaVersion === 1
      ? {
          ...persisted.data,
          phase: { owner: 'core' as const, phase: 'legacy_publication' as const },
        }
      : persisted.data,
});

export const publicationWorkflowRunAddressSchemaV1 = z.strictObject({
  ...publicationWorkflowInputDataSchemaV1.shape,
  workflowRunId: publicationWorkflowRunIdSchema,
});

export const publicationWorkflowStartResultSchemaV1 = z.strictObject({
  runId: publicationWorkflowRunIdSchema,
});

export const publicationWorkflowFailureAddressSchemaV1 = z.strictObject({
  ...publicationWorkflowRunAddressSchemaV1.shape,
  generation: publicationWorkflowGenerationSchema.nullable(),
});

export const publicationWorkflowFailureRecordSchemaV1 = z.strictObject({
  address: publicationWorkflowFailureAddressSchemaV1,
  failure: publicationFailureSchemaV1,
}).superRefine((record, context) => {
  if (
    record.address.generation === null
    && !publicationPreClaimExecutionFailureClassificationSchema.safeParse(
      record.failure.classification,
    ).success
  ) {
    context.addIssue({
      code: 'custom',
      path: ['failure', 'classification'],
      message: 'A pre-claim failure may only describe claim preconditions or infrastructure',
    });
  }
  if (
    record.address.generation !== null
    && record.failure.classification === 'workflow_start'
  ) {
    context.addIssue({
      code: 'custom',
      path: ['failure', 'classification'],
      message: 'A Workflow start failure cannot occur after execution is claimed',
    });
  }
});

export const publicationWorkflowFailureRecordSchemaV2 = z.strictObject({
  address: publicationWorkflowFailureAddressSchemaV1,
  phase: publicationWorkflowFailurePhaseContextSchemaV2,
  failure: publicationFailureSchemaV1,
}).superRefine((record, context) => {
  const durable = publicationWorkflowFailureStepInputDataSchemaV2.safeParse({
    releasePublicationId: record.address.releasePublicationId,
    attemptId: record.address.attemptId,
    generation: record.address.generation,
    phase: record.phase,
    failure: record.failure,
  });
  if (!durable.success) {
    for (const issue of durable.error.issues) {
      context.addIssue({
        code: 'custom',
        path: issue.path[0] === 'generation'
          ? ['address', ...issue.path]
          : issue.path,
        message: issue.message,
      });
    }
  }
  const legacy = publicationWorkflowFailureRecordSchemaV1.safeParse({
    address: record.address,
    failure: record.failure,
  });
  if (!legacy.success) {
    for (const issue of legacy.error.issues) {
      context.addIssue({
        code: 'custom',
        path: issue.path,
        message: issue.message,
      });
    }
  }
});

export const PUBLICATION_WORKFLOW_RETRY_AFTER_MAX_MILLISECONDS = 15 * 60 * 1_000;

export const classifiedPublicationWorkflowFailureSchema = z.strictObject({
  failure: publicationFailureSchemaV1,
  retryAfterMs: z.number()
    .int()
    .positive()
    .max(PUBLICATION_WORKFLOW_RETRY_AFTER_MAX_MILLISECONDS)
    .optional(),
});

export const publicationWorkflowClaimResultSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('acquired'),
    generation: publicationWorkflowGenerationSchema,
  }),
  z.strictObject({
    status: z.literal('terminal'),
    publicationStatus: z.enum(['succeeded', 'terminated']),
  }),
]);

export const publicationWorkflowPlanResultSchema = z.strictObject({
  assetObjectCount: z.number()
    .int()
    .nonnegative()
    .max(PUBLICATION_MAX_ASSET_OBJECTS)
    .safe(),
});

export const publicationWorkflowAssetResultSchema = z.strictObject({
  verifiedCount: z.number()
    .int()
    .nonnegative()
    .max(PUBLICATION_MAX_ASSET_OBJECTS)
    .safe(),
});

export const PUBLICATION_ASSET_WORK_CONCURRENCY = 2;

export const publicationWorkflowAssetWorkResultSchema = z.strictObject({
  objectIds: z.array(publicationObjectIdSchema)
    .max(PUBLICATION_MAX_ASSET_OBJECTS)
    .superRefine((objectIds, context) => {
      if (new Set(objectIds).size !== objectIds.length) {
        context.addIssue({
          code: 'custom',
          message: 'Publication asset work identities must be unique',
        });
      }
    }),
});

export const publicationWorkflowArtifactResultSchema = z.strictObject({
  artifactSha256: publicationArtifactIdentitySchemaV1.shape.sha256,
  byteLength: publicationArtifactIdentitySchemaV1.shape.byteLength,
});

export const registryPublicationRequestIdSchema = z.uuidv7();

export const publicationWorkflowPrepareRegistryResultSchema = z.strictObject({
  fence: publicationExecutionFenceSchemaV1,
  registryRequestId: registryPublicationRequestIdSchema,
});

export const publicationWorkflowPublishRegistryStepInputDataSchemaV1 = z.object({
  fence: publicationExecutionFenceSchemaV1,
  registryRequestId: registryPublicationRequestIdSchema,
});

export const publicationWorkflowPublishRegistryStepInputEnvelopeSchemaV1 =
  createEnvelopeSchema(
    PublicationWorkflowPublishRegistryStepInputSchemaVersion,
    publicationWorkflowPublishRegistryStepInputDataSchemaV1,
  );

export const publicationWorkflowPublishRegistryStepInputCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: PublicationWorkflowPublishRegistryStepInputSchemaVersion,
    dataSchema: publicationWorkflowPublishRegistryStepInputDataSchemaV1,
    persistedSchema: publicationWorkflowPublishRegistryStepInputEnvelopeSchemaV1,
    migrate: (persisted) => persisted.data,
  });

export const publicationWorkflowPublishRegistryResultSchema = z.strictObject({
  releaseId: packageReleaseIdSchema,
  changed: z.boolean(),
  recovery: z.enum(['committed', 'recovered']),
});

export const publicationWorkflowRecoveredRegistryResultSchema = z.strictObject({
  releaseId: publicationWorkflowPublishRegistryResultSchema.shape.releaseId,
  changed: publicationWorkflowPublishRegistryResultSchema.shape.changed,
  recovery: z.literal('recovered'),
});

/** @deprecated Only historical five-step Workflow/server code consumes this shape. */
export const publicationWorkflowFinalizeResultSchema = z.strictObject({
  releaseId: packageReleaseIdSchema,
  changed: z.boolean(),
});

/** Current V1 step data is additive at its root; nested identities stay strict. */
export function publicationWorkflowStepOutcomeSchema<Value extends z.ZodType>(
  valueSchema: Value,
) {
  return z.discriminatedUnion('status', [
    z.object({
      status: z.literal('completed'),
      value: valueSchema,
    }),
    z.object({
      status: z.literal('failed'),
      failure: publicationFailureSchemaV1,
    }),
  ]);
}

function publicationWorkflowLegacyStepOutcomeSchemaV0<Value extends z.ZodType>(
  valueSchema: Value,
) {
  return createUnversionedLegacySchema(z.discriminatedUnion('status', [
    z.strictObject({
      status: z.literal('completed'),
      value: valueSchema,
    }),
    z.strictObject({
      status: z.literal('failed'),
      failure: publicationFailureSchemaV1,
    }),
  ]));
}

function createPublicationWorkflowStepOutputContract<Value extends z.ZodType>(
  valueSchema: Value,
) {
  const dataSchema = publicationWorkflowStepOutcomeSchema(valueSchema);
  const envelopeSchema = createEnvelopeSchema(
    PublicationWorkflowStepOutputSchemaVersion,
    dataSchema,
  );
  const legacySchemaV0 = publicationWorkflowLegacyStepOutcomeSchemaV0(valueSchema);
  const codec = createVersionedEnvelopeCodec({
    schemaVersion: PublicationWorkflowStepOutputSchemaVersion,
    dataSchema,
    persistedSchema: z.union([envelopeSchema, legacySchemaV0]),
    migrate: (persisted) => 'schemaVersion' in persisted
      ? persisted.data
      : persisted,
  });
  return Object.freeze({ dataSchema, envelopeSchema, codec });
}

/** New six-stage steps have no historical unversioned outcome to migrate. */
function createCurrentPublicationWorkflowStepOutputContract<
  Value extends z.ZodType,
>(valueSchema: Value) {
  const dataSchema = publicationWorkflowStepOutcomeSchema(valueSchema);
  const envelopeSchema = createEnvelopeSchema(
    PublicationWorkflowStepOutputSchemaVersion,
    dataSchema,
  );
  const codec = createVersionedEnvelopeCodec({
    schemaVersion: PublicationWorkflowStepOutputSchemaVersion,
    dataSchema,
    persistedSchema: envelopeSchema,
    migrate: (persisted) => persisted.data,
  });
  return Object.freeze({ dataSchema, envelopeSchema, codec });
}

const publicationWorkflowClaimStepOutputContract =
  createPublicationWorkflowStepOutputContract(publicationWorkflowClaimResultSchema);
export const publicationWorkflowClaimStepOutputEnvelopeSchemaV1 =
  publicationWorkflowClaimStepOutputContract.envelopeSchema;
export const publicationWorkflowClaimStepOutputCodec =
  publicationWorkflowClaimStepOutputContract.codec;

const publicationWorkflowPlanStepOutputContract =
  createPublicationWorkflowStepOutputContract(publicationWorkflowPlanResultSchema);
export const publicationWorkflowPlanStepOutputEnvelopeSchemaV1 =
  publicationWorkflowPlanStepOutputContract.envelopeSchema;
export const publicationWorkflowPlanStepOutputCodec =
  publicationWorkflowPlanStepOutputContract.codec;

const publicationWorkflowAssetStepOutputContract =
  createPublicationWorkflowStepOutputContract(publicationWorkflowAssetResultSchema);
export const publicationWorkflowAssetStepOutputEnvelopeSchemaV1 =
  publicationWorkflowAssetStepOutputContract.envelopeSchema;
export const publicationWorkflowAssetStepOutputCodec =
  publicationWorkflowAssetStepOutputContract.codec;

const publicationWorkflowAssetWorkStepOutputContract =
  createCurrentPublicationWorkflowStepOutputContract(
    publicationWorkflowAssetWorkResultSchema,
  );
export const publicationWorkflowAssetWorkStepOutputEnvelopeSchemaV1 =
  publicationWorkflowAssetWorkStepOutputContract.envelopeSchema;
export const publicationWorkflowAssetWorkStepOutputCodec =
  publicationWorkflowAssetWorkStepOutputContract.codec;

const publicationWorkflowArtifactStepOutputContract =
  createPublicationWorkflowStepOutputContract(publicationWorkflowArtifactResultSchema);
export const publicationWorkflowArtifactStepOutputEnvelopeSchemaV1 =
  publicationWorkflowArtifactStepOutputContract.envelopeSchema;
export const publicationWorkflowArtifactStepOutputCodec =
  publicationWorkflowArtifactStepOutputContract.codec;

const publicationWorkflowPrepareRegistryStepOutputContract =
  createCurrentPublicationWorkflowStepOutputContract(
    publicationWorkflowPrepareRegistryResultSchema,
  );
export const publicationWorkflowPrepareRegistryStepOutputEnvelopeSchemaV1 =
  publicationWorkflowPrepareRegistryStepOutputContract.envelopeSchema;
export const publicationWorkflowPrepareRegistryStepOutputCodec =
  publicationWorkflowPrepareRegistryStepOutputContract.codec;

const publicationWorkflowPublishRegistryStepOutputContract =
  createCurrentPublicationWorkflowStepOutputContract(
    publicationWorkflowPublishRegistryResultSchema,
  );
export const publicationWorkflowPublishRegistryStepOutputEnvelopeSchemaV1 =
  publicationWorkflowPublishRegistryStepOutputContract.envelopeSchema;
export const publicationWorkflowPublishRegistryStepOutputCodec =
  publicationWorkflowPublishRegistryStepOutputContract.codec;

/** @deprecated Only historical five-step Workflow/server code consumes this codec. */
const publicationWorkflowFinalizeStepOutputContract =
  createPublicationWorkflowStepOutputContract(publicationWorkflowFinalizeResultSchema);
export const publicationWorkflowFinalizeStepOutputEnvelopeSchemaV1 =
  publicationWorkflowFinalizeStepOutputContract.envelopeSchema;
export const publicationWorkflowFinalizeStepOutputCodec =
  publicationWorkflowFinalizeStepOutputContract.codec;

export const publicationWorkflowFailureRecordStepResultDataSchemaV1 = z.object({
  recorded: z.literal(true),
});

export const publicationWorkflowFailureRecordStepResultEnvelopeSchemaV1 =
  createEnvelopeSchema(
    PublicationWorkflowStepOutputSchemaVersion,
    publicationWorkflowFailureRecordStepResultDataSchemaV1,
  );

export const publicationWorkflowFailureRecordStepResultDataSchemaV2 =
  z.discriminatedUnion('status', [
    z.object({ status: z.literal('recorded') }),
    z.object({
      status: z.literal('recovered_succeeded'),
      value: publicationWorkflowRecoveredRegistryResultSchema,
    }),
  ]);

export const publicationWorkflowFailureRecordStepResultEnvelopeSchemaV2 =
  createEnvelopeSchema(
    PublicationWorkflowFailureRecordStepResultSchemaVersion,
    publicationWorkflowFailureRecordStepResultDataSchemaV2,
  );

/** Historical V0 failure-record steps completed with an undefined result. */
export const publicationWorkflowFailureRecordStepResultLegacySchemaV0 =
  createUnversionedLegacySchema(z.undefined());

export const publicationWorkflowFailureRecordStepResultCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: PublicationWorkflowFailureRecordStepResultSchemaVersion,
    dataSchema: publicationWorkflowFailureRecordStepResultDataSchemaV2,
    persistedSchema: z.union([
      publicationWorkflowFailureRecordStepResultEnvelopeSchemaV2,
      publicationWorkflowFailureRecordStepResultEnvelopeSchemaV1,
      publicationWorkflowFailureRecordStepResultLegacySchemaV0,
    ]),
    migrate: (persisted) => persisted === undefined
      ? { status: 'recorded' as const }
      : persisted.schemaVersion === 1
        ? { status: 'recorded' as const }
        : persisted.data,
  });

export const publicationWorkflowResultDataSchemaV1 = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('terminal'),
    publicationStatus: z.enum(['succeeded', 'terminated']),
  }),
  z.object({
    status: z.literal('succeeded'),
    releaseId: packageReleaseIdSchema,
    changed: z.boolean(),
    assetObjectCount: publicationWorkflowPlanResultSchema.shape.assetObjectCount,
    verifiedAssetCount: publicationWorkflowAssetResultSchema.shape.verifiedCount,
    artifactSha256: publicationArtifactIdentitySchemaV1.shape.sha256,
    artifactByteLength: publicationArtifactIdentitySchemaV1.shape.byteLength,
  }),
]);

export const publicationWorkflowResultEnvelopeSchemaV1 = createEnvelopeSchema(
  PublicationWorkflowResultSchemaVersion,
  publicationWorkflowResultDataSchemaV1,
);

/** Historical V0 workflows returned an unversioned strict result object. */
export const publicationWorkflowResultLegacySchemaV0 = createUnversionedLegacySchema(
  z.discriminatedUnion('status', [
    z.strictObject({
      status: z.literal('terminal'),
      publicationStatus: z.enum(['succeeded', 'terminated']),
    }),
    z.strictObject({
      status: z.literal('succeeded'),
      releaseId: packageReleaseIdSchema,
      changed: z.boolean(),
      assetObjectCount: publicationWorkflowPlanResultSchema.shape.assetObjectCount,
      verifiedAssetCount: publicationWorkflowAssetResultSchema.shape.verifiedCount,
      artifactSha256: publicationArtifactIdentitySchemaV1.shape.sha256,
      artifactByteLength: publicationArtifactIdentitySchemaV1.shape.byteLength,
    }),
  ]),
);

export const publicationWorkflowResultCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationWorkflowResultSchemaVersion,
  dataSchema: publicationWorkflowResultDataSchemaV1,
  persistedSchema: z.union([
    publicationWorkflowResultEnvelopeSchemaV1,
    publicationWorkflowResultLegacySchemaV0,
  ]),
  migrate: (persisted) => 'schemaVersion' in persisted
    ? persisted.data
    : persisted,
});

export const publicationWorkflowDispatchPreparationSchema = z.discriminatedUnion(
  'status',
  [
    z.strictObject({
      status: z.literal('ready'),
      input: publicationWorkflowInputDataSchemaV1,
    }),
    z.strictObject({ status: z.literal('terminal') }),
  ],
);

export type PublicationWorkflowInputDataV1 = z.infer<
  typeof publicationWorkflowInputDataSchemaV1
>;
export type PublicationWorkflowInputEnvelopeV1 = z.infer<
  typeof publicationWorkflowInputEnvelopeSchemaV1
>;
export type PublicationWorkflowClaimedStepInputDataV1 = z.infer<
  typeof publicationWorkflowClaimedStepInputDataSchemaV1
>;
export type PublicationWorkflowClaimedStepInputEnvelopeV1 = z.infer<
  typeof publicationWorkflowClaimedStepInputEnvelopeSchemaV1
>;
export type PublicationWorkflowAssetWorkStepInputDataV1 = z.infer<
  typeof publicationWorkflowAssetWorkStepInputDataSchemaV1
>;
export type PublicationWorkflowAssetWorkStepInputEnvelopeV1 = z.infer<
  typeof publicationWorkflowAssetWorkStepInputEnvelopeSchemaV1
>;
export type PublicationWorkflowFailureStepInputDataV1 = z.infer<
  typeof publicationWorkflowFailureStepInputDataSchemaV1
>;
export type PublicationWorkflowFailureStepInputEnvelopeV1 = z.infer<
  typeof publicationWorkflowFailureStepInputEnvelopeSchemaV1
>;
export type PublicationWorkflowFailureStepInputDataV2 = z.infer<
  typeof publicationWorkflowFailureStepInputDataSchemaV2
>;
export type PublicationWorkflowFailureStepInputEnvelopeV2 = z.infer<
  typeof publicationWorkflowFailureStepInputEnvelopeSchemaV2
>;
export type PublicationWorkflowRunAddressV1 = z.infer<
  typeof publicationWorkflowRunAddressSchemaV1
>;
export type PublicationWorkflowStartResultV1 = z.infer<
  typeof publicationWorkflowStartResultSchemaV1
>;
export type PublicationWorkflowFailureAddress = z.infer<
  typeof publicationWorkflowFailureAddressSchemaV1
>;
export type PublicationWorkflowFailureRecordV1 = z.infer<
  typeof publicationWorkflowFailureRecordSchemaV1
>;
export type PublicationWorkflowFailureRecordV2 = z.infer<
  typeof publicationWorkflowFailureRecordSchemaV2
>;
export type PublicationWorkflowFailurePhase = z.infer<
  typeof publicationWorkflowFailurePhaseSchema
>;
export type PublicationWorkflowRegistryFailurePhase = z.infer<
  typeof publicationWorkflowRegistryFailurePhaseSchema
>;
export type PublicationWorkflowOperationPhase = z.infer<
  typeof publicationWorkflowOperationPhaseSchema
>;
export type PublicationWorkflowFailurePhaseContextV2 = z.infer<
  typeof publicationWorkflowFailurePhaseContextSchemaV2
>;
export type ClassifiedPublicationWorkflowFailure = z.infer<
  typeof classifiedPublicationWorkflowFailureSchema
>;
export type PublicationWorkflowClaimResult = z.infer<
  typeof publicationWorkflowClaimResultSchema
>;
export type PublicationWorkflowPlanResult = z.infer<
  typeof publicationWorkflowPlanResultSchema
>;
export type PublicationWorkflowAssetResult = z.infer<
  typeof publicationWorkflowAssetResultSchema
>;
export type PublicationWorkflowAssetWorkResult = z.infer<
  typeof publicationWorkflowAssetWorkResultSchema
>;
export type PublicationWorkflowArtifactResult = z.infer<
  typeof publicationWorkflowArtifactResultSchema
>;
export type PublicationWorkflowPrepareRegistryResult = z.infer<
  typeof publicationWorkflowPrepareRegistryResultSchema
>;
export type PublicationWorkflowPublishRegistryStepInputDataV1 = z.infer<
  typeof publicationWorkflowPublishRegistryStepInputDataSchemaV1
>;
export type PublicationWorkflowPublishRegistryStepInputEnvelopeV1 = z.infer<
  typeof publicationWorkflowPublishRegistryStepInputEnvelopeSchemaV1
>;
export type PublicationWorkflowPublishRegistryResult = z.infer<
  typeof publicationWorkflowPublishRegistryResultSchema
>;
export type PublicationWorkflowFinalizeResult = z.infer<
  typeof publicationWorkflowFinalizeResultSchema
>;
export type PublicationWorkflowClaimStepOutputEnvelopeV1 = z.infer<
  typeof publicationWorkflowClaimStepOutputEnvelopeSchemaV1
>;
export type PublicationWorkflowPlanStepOutputEnvelopeV1 = z.infer<
  typeof publicationWorkflowPlanStepOutputEnvelopeSchemaV1
>;
export type PublicationWorkflowAssetStepOutputEnvelopeV1 = z.infer<
  typeof publicationWorkflowAssetStepOutputEnvelopeSchemaV1
>;
export type PublicationWorkflowAssetWorkStepOutputEnvelopeV1 = z.infer<
  typeof publicationWorkflowAssetWorkStepOutputEnvelopeSchemaV1
>;
export type PublicationWorkflowArtifactStepOutputEnvelopeV1 = z.infer<
  typeof publicationWorkflowArtifactStepOutputEnvelopeSchemaV1
>;
export type PublicationWorkflowPrepareRegistryStepOutputEnvelopeV1 = z.infer<
  typeof publicationWorkflowPrepareRegistryStepOutputEnvelopeSchemaV1
>;
export type PublicationWorkflowPublishRegistryStepOutputEnvelopeV1 = z.infer<
  typeof publicationWorkflowPublishRegistryStepOutputEnvelopeSchemaV1
>;
export type PublicationWorkflowFinalizeStepOutputEnvelopeV1 = z.infer<
  typeof publicationWorkflowFinalizeStepOutputEnvelopeSchemaV1
>;
export type PublicationWorkflowFailureRecordStepResultEnvelopeV1 = z.infer<
  typeof publicationWorkflowFailureRecordStepResultEnvelopeSchemaV1
>;
export type PublicationWorkflowFailureRecordStepResultDataV2 = z.infer<
  typeof publicationWorkflowFailureRecordStepResultDataSchemaV2
>;
export type PublicationWorkflowFailureRecordStepResultEnvelopeV2 = z.infer<
  typeof publicationWorkflowFailureRecordStepResultEnvelopeSchemaV2
>;
export type PublicationWorkflowResultDataV1 = z.infer<
  typeof publicationWorkflowResultDataSchemaV1
>;
export type PublicationWorkflowResultEnvelopeV1 = z.infer<
  typeof publicationWorkflowResultEnvelopeSchemaV1
>;
export type PublicationWorkflowDispatchPreparation = z.infer<
  typeof publicationWorkflowDispatchPreparationSchema
>;

export type PublicationWorkflowFence = PublicationExecutionFenceV1;

export type PublicationWorkflowStepOutcome<Value> =
  | Readonly<{ status: 'completed'; value: Value }>
  | Readonly<{
      status: 'failed';
      failure: PublicationFailureV1;
    }>;

export type PublicationWorkflowStepExecution<Value> =
  | PublicationWorkflowStepOutcome<Value>
  | Readonly<{
      status: 'retry';
      failure: PublicationFailureV1;
      retryAfterMs?: number;
    }>;

/**
 * Pure publication execution port. The Workflow adapter and server composition
 * both depend on this domain contract, so neither layer owns the other's types.
 */
export interface WorkshopPublicationWorkflowStepService {
  registerAndClaimAttempt(
    address: PublicationWorkflowRunAddressV1,
  ): Promise<PublicationWorkflowClaimResult>;
  planObjects(fence: PublicationWorkflowFence): Promise<PublicationWorkflowPlanResult>;
  listUnverifiedAssetObjectIds(
    fence: PublicationWorkflowFence,
  ): Promise<PublicationWorkflowAssetWorkResult>;
  publishAsset(
    fence: PublicationWorkflowFence,
    objectId: string,
  ): Promise<PublicationWorkflowAssetResult>;
  buildAndPublishArtifact(
    fence: PublicationWorkflowFence,
  ): Promise<PublicationWorkflowArtifactResult>;
  /** @deprecated Draining V1 Workflow runs only; V2 uses Registry publication. */
  finalizePublication(
    fence: PublicationWorkflowFence,
  ): Promise<PublicationWorkflowFinalizeResult>;
  classifyFailure(
    phase: PublicationWorkflowFailurePhase,
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure;
  /**
   * Persist an attempt failure only. A null generation is valid solely for the
   * exact registered run before claim and never grants ledger, Blob, build, or
   * release mutation authority.
   */
  recordExecutionFailure(record: PublicationWorkflowFailureRecordV1): Promise<void>;
}

export type PrepareRegistryPublicationWorkflowStepInput = Readonly<{
  fence: PublicationWorkflowFence;
}>;

export type PublishRegistrySnapshotWorkflowStepInput = Readonly<{
  fence: PublicationWorkflowFence;
  registryRequestId: string;
}>;

/**
 * Registry owns the only steps that can cross the mutable current-pointer CAS.
 * Its failure recorder must reconcile the private origin pointer before it may
 * persist failure, and reports a recovered success when CAS already committed.
 */
export interface WorkshopRegistryPublicationWorkflowStepService {
  prepareRegistryPublication(
    input: PrepareRegistryPublicationWorkflowStepInput,
  ): Promise<Readonly<{ registryRequestId: string }>>;
  publishRegistrySnapshot(
    input: PublishRegistrySnapshotWorkflowStepInput,
  ): Promise<PublicationWorkflowPublishRegistryResult>;
  classifyFailure(
    phase: PublicationWorkflowRegistryFailurePhase,
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure;
  recordExecutionFailure(
    record: PublicationWorkflowFailureRecordV2,
  ): Promise<PublicationWorkflowFailureRecordStepResultDataV2>;
}

export interface WorkshopPublicationWorkflowDispatchService {
  prepareWorkflowDispatch(
    releasePublicationId: string,
  ): Promise<PublicationWorkflowDispatchPreparation>;
  /**
   * Register the real run returned by start(). This is idempotent when the
   * same run already claimed in its first step and rejects every different
   * run identity.
   */
  recordWorkflowStarted(record: PublicationWorkflowRunAddressV1): Promise<void>;
  /**
   * Finish only an unregistered, unclaimed attempt after start() throws. A
   * queued or claimed run must win this race and remain executable.
   */
  recordWorkflowStartFailure(record: Readonly<{
    releasePublicationId: string;
    attemptId: string;
    error: unknown;
  }>): Promise<void>;
}
