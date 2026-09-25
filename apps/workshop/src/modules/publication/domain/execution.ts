import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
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
export const PublicationWorkflowFailureStepInputSchemaVersion = 1 as const;
export const PublicationWorkflowPublishRegistryStepInputSchemaVersion = 1 as const;
export const PublicationWorkflowStepOutputSchemaVersion = 1 as const;
export const PublicationWorkflowPublishRegistryStepOutputSchemaVersion = 2 as const;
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

export const publicationWorkflowClaimedStepInputCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationWorkflowClaimedStepInputSchemaVersion,
  dataSchema: publicationWorkflowClaimedStepInputDataSchemaV1,
  persistedSchema: publicationWorkflowClaimedStepInputEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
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
 * Core owns the publication steps before Registry publication.
 */
export const publicationWorkflowFailurePhaseSchema = z.enum([
  'register_attempt',
  'publish_assets',
  'build_artifact',
]);

export const publicationWorkflowRegistryFailurePhaseSchema = z.enum([
  'prepare_registry_publication',
  'publish_registry_snapshot',
]);

export const publicationWorkflowOperationPhaseSchema = z.union([
  publicationWorkflowFailurePhaseSchema,
  publicationWorkflowRegistryFailurePhaseSchema,
]);

export const publicationWorkflowFailurePhaseContextSchemaV1 =
  z.discriminatedUnion('owner', [
    z.strictObject({
      owner: z.literal('core'),
      phase: publicationWorkflowFailurePhaseSchema,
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

export const publicationWorkflowFailureStepInputDataSchemaV1 = z.object({
  ...publicationWorkflowInputDataSchemaV1.shape,
  generation: publicationWorkflowGenerationSchema.nullable(),
  phase: publicationWorkflowFailurePhaseContextSchemaV1,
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
      || record.phase.owner === 'core'
        && record.phase.phase !== 'register_attempt'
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

export const publicationWorkflowFailureStepInputEnvelopeSchemaV1 = createEnvelopeSchema(
  PublicationWorkflowFailureStepInputSchemaVersion,
  publicationWorkflowFailureStepInputDataSchemaV1,
);

export const publicationWorkflowFailureStepInputCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: PublicationWorkflowFailureStepInputSchemaVersion,
  dataSchema: publicationWorkflowFailureStepInputDataSchemaV1,
});

export const publicationWorkflowRunAddressSchemaV1 = z.strictObject({
  ...publicationWorkflowInputDataSchemaV1.shape,
  workflowRunId: publicationWorkflowRunIdSchema,
});

export const publicationWorkflowFailureAddressSchemaV1 = z.strictObject({
  ...publicationWorkflowRunAddressSchemaV1.shape,
  generation: publicationWorkflowGenerationSchema.nullable(),
});

export const publicationWorkflowCoreFailureRecordSchema = z.strictObject({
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

export const publicationWorkflowFailureRecordSchemaV1 = z.strictObject({
  address: publicationWorkflowFailureAddressSchemaV1,
  phase: publicationWorkflowFailurePhaseContextSchemaV1,
  failure: publicationFailureSchemaV1,
}).superRefine((record, context) => {
  const durable = publicationWorkflowFailureStepInputDataSchemaV1.safeParse({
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
  const base = publicationWorkflowCoreFailureRecordSchema.safeParse({
    address: record.address,
    failure: record.failure,
  });
  if (!base.success) {
    for (const issue of base.error.issues) {
      context.addIssue({
        code: 'custom',
        path: issue.path,
        message: issue.message,
      });
    }
  }
});

export const PUBLICATION_WORKFLOW_RETRY_AFTER_MAX_MILLISECONDS = 15 * 60 * 1_000;

export const publicationWorkflowRetryAfterMillisecondsSchema = z.number()
  .int()
  .positive()
  .max(PUBLICATION_WORKFLOW_RETRY_AFTER_MAX_MILLISECONDS);

export const classifiedPublicationWorkflowFailureSchema = z.strictObject({
  failure: publicationFailureSchemaV1,
  retryAfterMs: publicationWorkflowRetryAfterMillisecondsSchema.optional(),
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
  assetObjectCount: z.number()
    .int()
    .nonnegative()
    .max(PUBLICATION_MAX_ASSET_OBJECTS)
    .safe(),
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

export const publicationWorkflowRegistryWaitResultSchema = z.object({
  status: z.literal('waiting'),
  retryAfterMs: publicationWorkflowRetryAfterMillisecondsSchema,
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

function createPublicationWorkflowStepOutputContractFromDataSchema<Data>(
  dataSchema: z.ZodType<Data>,
) {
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

function createPublicationWorkflowStepOutputContract<Value extends z.ZodType>(
  valueSchema: Value,
) {
  return createPublicationWorkflowStepOutputContractFromDataSchema(
    publicationWorkflowStepOutcomeSchema(valueSchema),
  );
}

const publicationWorkflowClaimStepOutputContract =
  createPublicationWorkflowStepOutputContract(publicationWorkflowClaimResultSchema);
export const publicationWorkflowClaimStepOutputEnvelopeSchemaV1 =
  publicationWorkflowClaimStepOutputContract.envelopeSchema;
export const publicationWorkflowClaimStepOutputCodec =
  publicationWorkflowClaimStepOutputContract.codec;

const publicationWorkflowAssetStepOutputContract =
  createPublicationWorkflowStepOutputContract(publicationWorkflowAssetResultSchema);
export const publicationWorkflowAssetStepOutputEnvelopeSchemaV1 =
  publicationWorkflowAssetStepOutputContract.envelopeSchema;
export const publicationWorkflowAssetStepOutputCodec =
  publicationWorkflowAssetStepOutputContract.codec;

const publicationWorkflowAssetWorkStepOutputContract =
  createPublicationWorkflowStepOutputContract(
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
  createPublicationWorkflowStepOutputContract(
    publicationWorkflowPrepareRegistryResultSchema,
  );
export const publicationWorkflowPrepareRegistryStepOutputEnvelopeSchemaV1 =
  publicationWorkflowPrepareRegistryStepOutputContract.envelopeSchema;
export const publicationWorkflowPrepareRegistryStepOutputCodec =
  publicationWorkflowPrepareRegistryStepOutputContract.codec;

const publicationWorkflowSealRegistryStepOutputContract =
  createPublicationWorkflowStepOutputContractFromDataSchema(z.union([
    publicationWorkflowStepOutcomeSchema(z.null()),
    publicationWorkflowRegistryWaitResultSchema,
  ]));
export const publicationWorkflowSealRegistryStepOutputCodec =
  publicationWorkflowSealRegistryStepOutputContract.codec;

export const publicationWorkflowPublishRegistryStepOutputDataSchemaV1 =
  publicationWorkflowStepOutcomeSchema(
    publicationWorkflowPublishRegistryResultSchema,
  );
export const publicationWorkflowPublishRegistryStepOutputEnvelopeSchemaV1 =
  createEnvelopeSchema(
    1,
    publicationWorkflowPublishRegistryStepOutputDataSchemaV1,
  );
export const publicationWorkflowPublishRegistryStepOutputDataSchemaV2 = z.union([
  publicationWorkflowPublishRegistryStepOutputDataSchemaV1,
  publicationWorkflowRegistryWaitResultSchema,
]);
export const publicationWorkflowPublishRegistryStepOutputEnvelopeSchemaV2 =
  createEnvelopeSchema(
    PublicationWorkflowPublishRegistryStepOutputSchemaVersion,
    publicationWorkflowPublishRegistryStepOutputDataSchemaV2,
  );
const publicationWorkflowPublishRegistryStepOutputPersistedSchema =
  z.discriminatedUnion('schemaVersion', [
    publicationWorkflowPublishRegistryStepOutputEnvelopeSchemaV1,
    publicationWorkflowPublishRegistryStepOutputEnvelopeSchemaV2,
  ]);
export const publicationWorkflowPublishRegistryStepOutputCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: PublicationWorkflowPublishRegistryStepOutputSchemaVersion,
    dataSchema: publicationWorkflowPublishRegistryStepOutputDataSchemaV2,
    persistedSchema: publicationWorkflowPublishRegistryStepOutputPersistedSchema,
    migrate: (persisted) => persisted.data,
  });

export const publicationWorkflowFailureRecordStepResultDataSchemaV1 =
  z.discriminatedUnion('status', [
    z.object({ status: z.literal('recorded') }),
    z.object({
      status: z.literal('recovered_succeeded'),
      value: publicationWorkflowRecoveredRegistryResultSchema,
    }),
  ]);

export const publicationWorkflowFailureRecordStepResultDataSchemaV2 =
  z.union([
    publicationWorkflowFailureRecordStepResultDataSchemaV1,
    publicationWorkflowRegistryWaitResultSchema,
  ]);

export const publicationWorkflowFailureRecordStepResultEnvelopeSchemaV1 =
  createEnvelopeSchema(
    1,
    publicationWorkflowFailureRecordStepResultDataSchemaV1,
  );

export const publicationWorkflowFailureRecordStepResultEnvelopeSchemaV2 =
  createEnvelopeSchema(
    PublicationWorkflowFailureRecordStepResultSchemaVersion,
    publicationWorkflowFailureRecordStepResultDataSchemaV2,
  );

const publicationWorkflowFailureRecordStepResultPersistedSchema =
  z.discriminatedUnion('schemaVersion', [
    publicationWorkflowFailureRecordStepResultEnvelopeSchemaV1,
    publicationWorkflowFailureRecordStepResultEnvelopeSchemaV2,
  ]);

export const publicationWorkflowFailureRecordStepResultCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: PublicationWorkflowFailureRecordStepResultSchemaVersion,
    dataSchema: publicationWorkflowFailureRecordStepResultDataSchemaV2,
    persistedSchema: publicationWorkflowFailureRecordStepResultPersistedSchema,
    migrate: (persisted) => persisted.data,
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
    assetObjectCount: publicationWorkflowArtifactResultSchema.shape.assetObjectCount,
    verifiedAssetCount: publicationWorkflowAssetResultSchema.shape.verifiedCount,
    artifactSha256: publicationArtifactIdentitySchemaV1.shape.sha256,
    artifactByteLength: publicationArtifactIdentitySchemaV1.shape.byteLength,
  }),
]);

export const publicationWorkflowResultEnvelopeSchemaV1 = createEnvelopeSchema(
  PublicationWorkflowResultSchemaVersion,
  publicationWorkflowResultDataSchemaV1,
);

export const publicationWorkflowResultCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationWorkflowResultSchemaVersion,
  dataSchema: publicationWorkflowResultDataSchemaV1,
  persistedSchema: publicationWorkflowResultEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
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
export type PublicationWorkflowRunAddressV1 = z.infer<
  typeof publicationWorkflowRunAddressSchemaV1
>;
export type PublicationWorkflowFailureAddress = z.infer<
  typeof publicationWorkflowFailureAddressSchemaV1
>;
export type PublicationWorkflowFailureRecordV1 = z.infer<
  typeof publicationWorkflowFailureRecordSchemaV1
>;
export type PublicationWorkflowCoreFailureRecord = z.infer<
  typeof publicationWorkflowCoreFailureRecordSchema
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
export type PublicationWorkflowFailurePhaseContextV1 = z.infer<
  typeof publicationWorkflowFailurePhaseContextSchemaV1
>;
export type ClassifiedPublicationWorkflowFailure = z.infer<
  typeof classifiedPublicationWorkflowFailureSchema
>;
export type PublicationWorkflowClaimResult = z.infer<
  typeof publicationWorkflowClaimResultSchema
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
export type PublicationWorkflowRegistryWaitResult = z.infer<
  typeof publicationWorkflowRegistryWaitResultSchema
>;
export type PublicationWorkflowPublishRegistryStepOutputDataV1 = z.infer<
  typeof publicationWorkflowPublishRegistryStepOutputDataSchemaV1
>;
export type PublicationWorkflowPublishRegistryStepOutputDataV2 = z.infer<
  typeof publicationWorkflowPublishRegistryStepOutputDataSchemaV2
>;
export type PublicationWorkflowClaimStepOutputEnvelopeV1 = z.infer<
  typeof publicationWorkflowClaimStepOutputEnvelopeSchemaV1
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
export type PublicationWorkflowPublishRegistryStepOutputEnvelopeV2 = z.infer<
  typeof publicationWorkflowPublishRegistryStepOutputEnvelopeSchemaV2
>;
export type PublicationWorkflowFailureRecordStepResultDataV1 = z.infer<
  typeof publicationWorkflowFailureRecordStepResultDataSchemaV1
>;
export type PublicationWorkflowFailureRecordStepResultDataV2 = z.infer<
  typeof publicationWorkflowFailureRecordStepResultDataSchemaV2
>;
export type PublicationWorkflowFailureRecordStepResultEnvelopeV1 = z.infer<
  typeof publicationWorkflowFailureRecordStepResultEnvelopeSchemaV1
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
  | PublicationWorkflowRegistryWaitResult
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
  classifyFailure(
    phase: PublicationWorkflowFailurePhase,
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure;
  /**
   * Persist an attempt failure only. A null generation is valid solely for the
   * exact registered run before claim and never grants ledger, Blob, build, or
   * release mutation authority.
   */
  recordExecutionFailure(record: PublicationWorkflowCoreFailureRecord): Promise<void>;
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
  sealRegistrySnapshot(
    input: PublishRegistrySnapshotWorkflowStepInput,
  ): Promise<void>;
  commitRegistrySnapshot(
    input: PublishRegistrySnapshotWorkflowStepInput,
  ): Promise<PublicationWorkflowPublishRegistryResult>;
  /** Historical WDK step calls the same two operations in sequence. */
  publishRegistrySnapshot(
    input: PublishRegistrySnapshotWorkflowStepInput,
  ): Promise<PublicationWorkflowPublishRegistryResult>;
  classifyFailure(
    phase: PublicationWorkflowRegistryFailurePhase,
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure;
  recordExecutionFailure(
    record: PublicationWorkflowFailureRecordV1,
  ): Promise<Exclude<
    PublicationWorkflowFailureRecordStepResultDataV2,
    PublicationWorkflowRegistryWaitResult
  >>;
}
