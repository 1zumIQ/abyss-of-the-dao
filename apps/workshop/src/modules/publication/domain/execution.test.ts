import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  publicationWorkflowFailureAddressSchemaV1,
  publicationWorkflowCoreFailureRecordSchema,
  publicationWorkflowArtifactStepOutputCodec,
  publicationWorkflowAssetStepOutputCodec,
  publicationWorkflowAssetWorkStepInputCodec,
  publicationWorkflowAssetWorkStepOutputCodec,
  publicationWorkflowClaimedStepInputCodec,
  publicationWorkflowClaimStepOutputCodec,
  publicationWorkflowFailureRecordStepResultCodec,
  publicationWorkflowFailureStepInputCodec,
  publicationWorkflowInputCodec,
  publicationWorkflowPrepareRegistryStepOutputCodec,
  publicationWorkflowPublishRegistryStepInputCodec,
  publicationWorkflowPublishRegistryStepOutputCodec,
  publicationWorkflowResultCodec,
  publicationWorkflowResultDataSchemaV1,
  publicationWorkflowStepOutcomeSchema,
} from './execution';
import { projectVisiblePublicationState } from './visible-state';

const input = Object.freeze({
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
});
const generation = 7;
const workflowRunId = 'run-workshop-execution-contract';
const registryRequestId = '019b1022-8a8e-7a86-96e8-3d458ac37104';
const assetObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37105';
const safeFailure = Object.freeze({
  code: 'PUBLICATION_BUILD_FAILED',
  classification: 'artifact_build' as const,
  retryable: false,
  safeMessage: 'The artifact could not be built safely',
});

type TestEnvelopeCodec<Data> = Readonly<{
  encode(data: Data): Readonly<{ schemaVersion: number; data: Data }>;
  decode(persisted: unknown): Readonly<{ schemaVersion: number; data: Data }>;
}>;

function expectCurrentStepOutputContract<Data>(
  codec: TestEnvelopeCodec<Data>,
  outcome: Data,
  schemaVersion = 1,
): void {
  const encoded = codec.encode(outcome);
  expect(encoded).toEqual({ schemaVersion, data: outcome });
  expect(codec.decode({
    ...encoded,
    resumeRootField: 'ignored',
    data: { ...encoded.data, resumeDataField: 'ignored' },
  })).toEqual(encoded);
  expect(() => codec.decode(outcome)).toThrow();
  expect(() => codec.decode({
    schemaVersion: schemaVersion + 1,
    data: outcome,
  })).toThrow();
}

describe('publication execution contracts', () => {
  it('roundtrips the current Workflow input envelope', () => {
    const encoded = publicationWorkflowInputCodec.encode(input);
    expect(encoded).toEqual({ schemaVersion: 1, data: input });
    expect(publicationWorkflowInputCodec.decode(encoded).data).toEqual(input);
  });

  it('strips current-version additions and fails closed for future versions', () => {
    expect(() => publicationWorkflowInputCodec.decode({
      schemaVersion: 2,
      data: input,
    })).toThrow();
    expect(publicationWorkflowInputCodec.decode({
      schemaVersion: 1,
      data: { ...input, generation: 1 },
      traceId: 'old-runtime-field',
    })).toEqual({ schemaVersion: 1, data: input });
  });

  it('round-trips the current claimed-step envelope', () => {
    const encoded = publicationWorkflowClaimedStepInputCodec.encode({
      ...input,
      generation,
    });
    expect(encoded).toEqual({
      schemaVersion: 1,
      data: { ...input, generation },
    });
    expect(publicationWorkflowClaimedStepInputCodec.decode({
      ...encoded,
      resumeRootField: 'ignored',
      data: { ...encoded.data, resumeDataField: 'ignored' },
    })).toEqual(encoded);
    expect(() => publicationWorkflowClaimedStepInputCodec.decode({
      schemaVersion: 2,
      data: encoded.data,
    })).toThrow();
  });

  it('binds each current asset step to one stable object identity', () => {
    const data = { ...input, generation, objectId: assetObjectId };
    const encoded = publicationWorkflowAssetWorkStepInputCodec.encode(data);

    expect(encoded).toEqual({ schemaVersion: 1, data });
    expect(publicationWorkflowAssetWorkStepInputCodec.decode({
      ...encoded,
      data: { ...encoded.data, additiveField: 'ignored' },
    })).toEqual(encoded);
    expect(() => publicationWorkflowAssetWorkStepInputCodec.decode({
      schemaVersion: 2,
      data,
    })).toThrow();
    expect(() => publicationWorkflowAssetWorkStepInputCodec.decode({
      schemaVersion: 1,
      data: { ...data, objectId: 'not-an-object-id' },
    })).toThrow();
  });

  it('keeps current failure-step envelopes strict', () => {
    const encoded = publicationWorkflowFailureStepInputCodec.encode({
      ...input,
      generation,
      phase: { owner: 'core', phase: 'build_artifact' },
      failure: safeFailure,
    });
    expect(publicationWorkflowFailureStepInputCodec.decode({
      ...encoded,
      resumeRootField: 'ignored',
      data: { ...encoded.data, resumeDataField: 'ignored' },
    })).toEqual(encoded);
    expect(() => publicationWorkflowFailureStepInputCodec.decode({
      ...encoded,
      data: {
        ...encoded.data,
        failure: { ...safeFailure, providerDetail: 'secret' },
      },
    })).toThrow();
    expect(() => publicationWorkflowFailureStepInputCodec.decode({
      schemaVersion: 2,
      data: encoded.data,
    })).toThrow();
  });

  it('requires current Registry request binding for publish failures', () => {
    const encoded = publicationWorkflowFailureStepInputCodec.encode({
      ...input,
      generation,
      phase: {
        owner: 'registry',
        phase: 'publish_registry_snapshot',
        registryRequestId,
      },
      failure: safeFailure,
    });
    expect(encoded.schemaVersion).toBe(1);
    expect(() => publicationWorkflowFailureStepInputCodec.decode({
      ...encoded,
      data: {
        ...encoded.data,
        phase: {
          owner: 'registry',
          phase: 'publish_registry_snapshot',
          registryRequestId: null,
        },
      },
    })).toThrow(expect.objectContaining({
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ['data', 'phase', 'registryRequestId'] }),
      ]),
    }));
    expect(() => publicationWorkflowFailureStepInputCodec.encode({
      ...input,
      generation,
      phase: {
        owner: 'registry',
        phase: 'prepare_registry_publication',
        registryRequestId,
      },
      failure: safeFailure,
    })).toThrow(expect.objectContaining({
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ['data', 'phase', 'registryRequestId'] }),
      ]),
    }));
    expect(() => publicationWorkflowFailureStepInputCodec.encode({
      ...input,
      generation: null,
      phase: {
        owner: 'registry',
        phase: 'prepare_registry_publication',
        registryRequestId: null,
      },
      failure: safeFailure,
    })).toThrow();
  });

  it('keeps execution failure addresses strict before and after claim', () => {
    expect(publicationWorkflowFailureAddressSchemaV1.parse({
      ...input,
      generation: 1,
      workflowRunId: 'run-claimed',
    })).toEqual({
      ...input,
      generation: 1,
      workflowRunId: 'run-claimed',
    });
    expect(publicationWorkflowFailureAddressSchemaV1.parse({
      ...input,
      generation: null,
      workflowRunId: 'run-before-claim',
    })).toEqual({
      ...input,
      generation: null,
      workflowRunId: 'run-before-claim',
    });
    expect(() => publicationWorkflowFailureAddressSchemaV1.parse({
      ...input,
      generation: 1,
      workflowRunId: 'run-claimed',
      rawProviderDetail: 'secret',
    })).toThrow();
  });

  it('limits pre-claim failure writes to claim-safe classifications', () => {
    const address = {
      ...input,
      generation: null,
      workflowRunId: 'run-before-claim',
    };
    expect(publicationWorkflowCoreFailureRecordSchema.parse({
      address,
      failure: {
        code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'Publication infrastructure is temporarily unavailable',
      },
    }).address.generation).toBeNull();
    expect(() => publicationWorkflowCoreFailureRecordSchema.parse({
      address,
      failure: {
        code: 'PUBLICATION_OBJECT_IDENTITY_CONFLICT',
        classification: 'object_verification',
        retryable: false,
        safeMessage: 'An immutable object has conflicting content',
      },
    })).toThrow();
  });

  it('keeps dispatcher start failures outside claimed execution records', () => {
    expect(() => publicationWorkflowCoreFailureRecordSchema.parse({
      address: {
        ...input,
        generation: 1,
        workflowRunId: 'run-claimed',
      },
      failure: {
        code: 'WORKFLOW_START_FAILED',
        classification: 'workflow_start',
        retryable: true,
        safeMessage: 'Workflow did not start',
      },
    })).toThrow();
  });

  it('versions every durable current step outcome', () => {
    expectCurrentStepOutputContract(publicationWorkflowClaimStepOutputCodec, {
      status: 'completed',
      value: { status: 'acquired', generation },
    });
    expectCurrentStepOutputContract(publicationWorkflowAssetStepOutputCodec, {
      status: 'completed',
      value: { verifiedCount: 2 },
    });
    expectCurrentStepOutputContract(
      publicationWorkflowAssetWorkStepOutputCodec,
      {
        status: 'completed',
        value: { objectIds: [assetObjectId] },
      },
    );
    expect(() => publicationWorkflowAssetWorkStepOutputCodec.encode({
      status: 'completed',
      value: { objectIds: [assetObjectId, assetObjectId] },
    })).toThrow();
    expectCurrentStepOutputContract(publicationWorkflowArtifactStepOutputCodec, {
      status: 'completed',
      value: { assetObjectCount: 2, artifactSha256: 'a'.repeat(64), byteLength: 512 },
    });
    const fence = {
      ...input,
      generation,
      workflowRunId,
    };
    expectCurrentStepOutputContract(
      publicationWorkflowPrepareRegistryStepOutputCodec,
      {
        status: 'completed',
        value: { fence, registryRequestId },
      },
    );
    const completedRegistryPublication = {
      status: 'completed' as const,
      value: {
        releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
        changed: true,
        recovery: 'committed' as const,
      },
    };
    expectCurrentStepOutputContract(
      publicationWorkflowPublishRegistryStepOutputCodec,
      completedRegistryPublication,
      2,
    );
    expectCurrentStepOutputContract(
      publicationWorkflowPublishRegistryStepOutputCodec,
      { status: 'waiting', retryAfterMs: 60_000 },
      2,
    );
    expect(publicationWorkflowPublishRegistryStepOutputCodec.decode({
      schemaVersion: 1,
      data: completedRegistryPublication,
    })).toEqual({
      schemaVersion: 2,
      data: completedRegistryPublication,
    });
    expect(() => publicationWorkflowPublishRegistryStepOutputCodec.decode({
      schemaVersion: 1,
      data: { status: 'waiting', retryAfterMs: 60_000 },
    })).toThrow();
    expect(() => publicationWorkflowPublishRegistryStepOutputCodec.encode({
      status: 'waiting',
      retryAfterMs: 15 * 60 * 1_000 + 1,
    })).toThrow();
  });

  it('binds the publish step to the exact prepared fence and Registry request', () => {
    const data = {
      fence: { ...input, generation, workflowRunId },
      registryRequestId,
    };
    const encoded = publicationWorkflowPublishRegistryStepInputCodec.encode(data);
    expect(encoded).toEqual({ schemaVersion: 1, data });
    expect(publicationWorkflowPublishRegistryStepInputCodec.decode({
      ...encoded,
      data: { ...encoded.data, additiveField: 'ignored' },
    })).toEqual(encoded);
    expect(() => publicationWorkflowPublishRegistryStepInputCodec.decode({
      schemaVersion: 2,
      data,
    })).toThrow();
    expect(() => publicationWorkflowPublishRegistryStepInputCodec.decode({
      ...encoded,
      data: {
        ...data,
        fence: { ...data.fence, providerDetail: 'secret' },
      },
    })).toThrow();
  });

  it('versions current failure-record acknowledgements', () => {
    const encoded = publicationWorkflowFailureRecordStepResultCodec.encode({
      status: 'recorded',
    });
    expect(encoded).toEqual({ schemaVersion: 2, data: { status: 'recorded' } });
    expect(() => publicationWorkflowFailureRecordStepResultCodec.decode(undefined)).toThrow();
    expect(() => publicationWorkflowFailureRecordStepResultCodec.decode({
      schemaVersion: 1,
      data: { recorded: true },
    })).toThrow();
    expect(publicationWorkflowFailureRecordStepResultCodec.decode({
      ...encoded,
      resumeRootField: 'ignored',
      data: { ...encoded.data, resumeDataField: 'ignored' },
    })).toEqual(encoded);
    expect(() => publicationWorkflowFailureRecordStepResultCodec.decode({
      schemaVersion: 3,
      data: { status: 'recorded' },
    })).toThrow();
    expect(publicationWorkflowFailureRecordStepResultCodec.encode({
      status: 'recovered_succeeded',
      value: {
        releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
        changed: true,
        recovery: 'recovered',
      },
    }).data.status).toBe('recovered_succeeded');
    expect(publicationWorkflowFailureRecordStepResultCodec.encode({
      status: 'waiting',
      retryAfterMs: 60_000,
    }).data.status).toBe('waiting');
    expect(publicationWorkflowFailureRecordStepResultCodec.decode({
      schemaVersion: 1,
      data: { status: 'recorded' },
    })).toEqual(encoded);
    expect(() => publicationWorkflowFailureRecordStepResultCodec.decode({
      schemaVersion: 1,
      data: {
        status: 'recovered_succeeded',
        value: {
          releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
          changed: true,
          recovery: 'committed',
        },
      },
    })).toThrow();
  });

  it('writes current final-result envelopes', () => {
    const terminal = {
      status: 'terminal',
      publicationStatus: 'terminated' as const,
    };
    expect(() => publicationWorkflowResultCodec.decode(terminal)).toThrow();

    const succeeded = {
      status: 'succeeded',
      releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
      changed: true,
      assetObjectCount: 2,
      verifiedAssetCount: 2,
      artifactSha256: 'a'.repeat(64),
      artifactByteLength: 512,
    } as const;
    const encoded = publicationWorkflowResultCodec.encode(succeeded);
    expect(encoded).toEqual({ schemaVersion: 1, data: succeeded });
    expect(publicationWorkflowResultCodec.decode({
      ...encoded,
      resumeRootField: 'ignored',
      data: { ...encoded.data, resumeDataField: 'ignored' },
    })).toEqual(encoded);
    expect(() => publicationWorkflowResultCodec.decode(succeeded)).toThrow();
    expect(() => publicationWorkflowResultCodec.decode({
      schemaVersion: 2,
      data: succeeded,
    })).toThrow();
    expect(() => publicationWorkflowResultCodec.decode({
      schemaVersion: 1,
      data: { status: 'unknown' },
    })).toThrow();
  });

  it('allows only safe persisted failures to cross a step boundary', () => {
    const schema = publicationWorkflowStepOutcomeSchema(
      publicationWorkflowResultDataSchemaV1,
    );
    expect(schema.parse({
      status: 'failed',
      failure: safeFailure,
      resumeDataField: 'ignored',
    }).status).toBe('failed');
    expect(() => schema.parse({
      status: 'failed',
      failure: { ...safeFailure, rawError: 'provider credential' },
    })).toThrow();
  });
});

describe('visible publication state', () => {
  const attemptId = input.attemptId;
  const activityUpdatedAt = '2026-08-20T00:01:00.000900Z';
  const inactiveFacts = {
    leaseGeneration: 0,
    activeAttemptId: null,
    activeWorkflowRunId: null,
    leaseExpired: null,
    retryAvailableAt: null,
    activityUpdatedAt,
  } as const;

  it.each([
    ['pending', 'failed', 'failed'],
    ['failed', 'pending', 'pending'],
    ['pending', 'pending', 'pending'],
    ['failed', 'failed', 'failed'],
  ] as const)(
    'projects aggregate %s with latest %s as retryable %s',
    (aggregateStatus, attemptStatus, status) => {
      expect(projectVisiblePublicationState({
        ...inactiveFacts,
        aggregateStatus,
        latestAttemptFailureRetryable: attemptStatus === 'failed' ? true : null,
        latestAttempt: {
          attemptId,
          status: attemptStatus,
          generation: null,
          workflowRunId: null,
        },
      })).toEqual({
        status,
        canRetry: true,
        retryAvailableAt: null,
        updatedAt: activityUpdatedAt,
      });
    },
  );

  it.each([
    [false, false],
    [true, true],
  ] as const)('uses the database-clock lease result for a running fence', (
    leaseExpired,
    canRetry,
  ) => {
    expect(projectVisiblePublicationState({
      aggregateStatus: 'running',
      leaseGeneration: 3,
      activeAttemptId: attemptId,
      activeWorkflowRunId: workflowRunId,
      leaseExpired,
      retryAvailableAt: null,
      activityUpdatedAt,
      latestAttemptFailureRetryable: null,
      latestAttempt: {
        attemptId,
        status: 'running',
        generation: 3,
        workflowRunId,
      },
    })).toEqual({
      status: 'running',
      canRetry,
      retryAvailableAt: null,
      updatedAt: activityUpdatedAt,
    });
  });

  it('waits on the Registry lease after the execution lease expires', () => {
    const retryAvailableAt = '2026-08-20T00:11:00.000Z';
    expect(projectVisiblePublicationState({
      aggregateStatus: 'running',
      leaseGeneration: 3,
      activeAttemptId: attemptId,
      activeWorkflowRunId: workflowRunId,
      leaseExpired: true,
      retryAvailableAt,
      activityUpdatedAt,
      latestAttemptFailureRetryable: null,
      latestAttempt: {
        attemptId,
        status: 'running',
        generation: 3,
        workflowRunId,
      },
    })).toEqual({
      status: 'running',
      canRetry: false,
      retryAvailableAt,
      updatedAt: activityUpdatedAt,
    });
  });

  it('projects terminal success and fails closed on an impossible fence', () => {
    expect(projectVisiblePublicationState({
      ...inactiveFacts,
      aggregateStatus: 'succeeded',
      latestAttemptFailureRetryable: null,
      latestAttempt: {
        attemptId,
        status: 'succeeded',
        generation: 1,
        workflowRunId,
      },
    })).toEqual({
      status: 'succeeded',
      canRetry: false,
      retryAvailableAt: null,
      updatedAt: activityUpdatedAt,
    });

    expect(() => projectVisiblePublicationState({
      aggregateStatus: 'running',
      leaseGeneration: 2,
      activeAttemptId: attemptId,
      activeWorkflowRunId: workflowRunId,
      leaseExpired: false,
      retryAvailableAt: null,
      activityUpdatedAt,
      latestAttemptFailureRetryable: null,
      latestAttempt: {
        attemptId,
        status: 'running',
        generation: 1,
        workflowRunId,
      },
    })).toThrow(/fence/u);
  });

  it('keeps a terminal failed attempt non-retryable', () => {
    expect(projectVisiblePublicationState({
      ...inactiveFacts,
      aggregateStatus: 'failed',
      latestAttemptFailureRetryable: false,
      latestAttempt: {
        attemptId,
        status: 'failed',
        generation: null,
        workflowRunId: null,
      },
    })).toEqual({
      status: 'failed',
      canRetry: false,
      retryAvailableAt: null,
      updatedAt: activityUpdatedAt,
    });
  });
});

// ---------------------------------------------------------------------------
// Frozen-byte conformance fixtures (docs/architecture/schema-evolution.md §7).
// Each string is hand-authored from the release-revision (e69328810b) writer
// shape for its envelope version and pinned as literal bytes; fixtures must
// never be regenerated from the live schema.
// ---------------------------------------------------------------------------

const frozenReleaseId = '019b1022-8a8e-7a86-96e8-3d458ac37103';

const frozenWorkflowInputV1 = `{"schemaVersion":1,"data":{"releasePublicationId":"${input.releasePublicationId}","attemptId":"${input.attemptId}"}}`;
const frozenClaimedStepInputV1 = `{"schemaVersion":1,"data":{"releasePublicationId":"${input.releasePublicationId}","attemptId":"${input.attemptId}","generation":${generation}}}`;
const frozenAssetWorkStepInputV1 = `{"schemaVersion":1,"data":{"releasePublicationId":"${input.releasePublicationId}","attemptId":"${input.attemptId}","generation":${generation},"objectId":"${assetObjectId}"}}`;
const frozenPublishRegistryStepInputV1 = `{"schemaVersion":1,"data":{"fence":{"releasePublicationId":"${input.releasePublicationId}","attemptId":"${input.attemptId}","generation":${generation},"workflowRunId":"${workflowRunId}"},"registryRequestId":"${registryRequestId}"}}`;
const frozenFailureStepInputV1 = `{"schemaVersion":1,"data":{"releasePublicationId":"${input.releasePublicationId}","attemptId":"${input.attemptId}","generation":${generation},"phase":{"owner":"core","phase":"build_artifact"},"failure":{"code":"PUBLICATION_BUILD_FAILED","classification":"artifact_build","retryable":false,"safeMessage":"The artifact could not be built safely"}}}`;

const frozenClaimStepOutputV1 = `{"schemaVersion":1,"data":{"status":"completed","value":{"status":"acquired","generation":${generation}}}}`;
const frozenAssetStepOutputV1 = `{"schemaVersion":1,"data":{"status":"completed","value":{"verifiedCount":2}}}`;
const frozenAssetWorkStepOutputV1 = `{"schemaVersion":1,"data":{"status":"completed","value":{"objectIds":["${assetObjectId}"]}}}`;
const frozenArtifactStepOutputV1 = `{"schemaVersion":1,"data":{"status":"completed","value":{"assetObjectCount":2,"artifactSha256":"${'a'.repeat(64)}","byteLength":512}}}`;
const frozenPrepareRegistryStepOutputV1 = `{"schemaVersion":1,"data":{"status":"completed","value":{"fence":{"releasePublicationId":"${input.releasePublicationId}","attemptId":"${input.attemptId}","generation":${generation},"workflowRunId":"${workflowRunId}"},"registryRequestId":"${registryRequestId}"}}}`;
const frozenPublishRegistryStepOutputV1Failed = `{"schemaVersion":1,"data":{"status":"failed","failure":{"code":"PUBLICATION_BUILD_FAILED","classification":"artifact_build","retryable":false,"safeMessage":"The artifact could not be built safely"}}}`;
const frozenPublishRegistryStepOutputV2Waiting = `{"schemaVersion":2,"data":{"status":"waiting","retryAfterMs":60000}}`;
const frozenFailureRecordStepResultV1Recovered = `{"schemaVersion":1,"data":{"status":"recovered_succeeded","value":{"releaseId":"${frozenReleaseId}","changed":true,"recovery":"recovered"}}}`;
const frozenFailureRecordStepResultV2Waiting = `{"schemaVersion":2,"data":{"status":"waiting","retryAfterMs":60000}}`;
const frozenWorkflowResultV1Succeeded = `{"schemaVersion":1,"data":{"status":"succeeded","releaseId":"${frozenReleaseId}","changed":true,"assetObjectCount":2,"verifiedAssetCount":2,"artifactSha256":"${'a'.repeat(64)}","artifactByteLength":512}}`;

describe('frozen publication Workflow envelope bytes', () => {
  it('reads shipped frozen v1 step input bytes', () => {
    expect(decodeFrozenBytes(publicationWorkflowInputCodec, frozenWorkflowInputV1))
      .toEqual({ schemaVersion: 1, data: input });

    const claimed = decodeFrozenBytes(
      publicationWorkflowClaimedStepInputCodec,
      frozenClaimedStepInputV1,
    );
    expect(claimed.schemaVersion).toBe(1);
    expect(claimed.data.generation).toBe(generation);

    const assetWork = decodeFrozenBytes(
      publicationWorkflowAssetWorkStepInputCodec,
      frozenAssetWorkStepInputV1,
    );
    expect(assetWork.schemaVersion).toBe(1);
    expect(assetWork.data.objectId).toBe(assetObjectId);

    const publishInput = decodeFrozenBytes(
      publicationWorkflowPublishRegistryStepInputCodec,
      frozenPublishRegistryStepInputV1,
    );
    expect(publishInput.schemaVersion).toBe(1);
    expect(publishInput.data.fence.workflowRunId).toBe(workflowRunId);

    const failureInput = decodeFrozenBytes(
      publicationWorkflowFailureStepInputCodec,
      frozenFailureStepInputV1,
    );
    expect(failureInput.schemaVersion).toBe(1);
    expect(failureInput.data.phase).toEqual({ owner: 'core', phase: 'build_artifact' });
  });

  it('reads shipped frozen v1 step output bytes for every durable step', () => {
    expect(decodeFrozenBytes(publicationWorkflowClaimStepOutputCodec, frozenClaimStepOutputV1))
      .toEqual({ schemaVersion: 1, data: { status: 'completed', value: { status: 'acquired', generation } } });
    expect(decodeFrozenBytes(publicationWorkflowAssetStepOutputCodec, frozenAssetStepOutputV1))
      .toEqual({ schemaVersion: 1, data: { status: 'completed', value: { verifiedCount: 2 } } });
    expect(decodeFrozenBytes(publicationWorkflowAssetWorkStepOutputCodec, frozenAssetWorkStepOutputV1))
      .toEqual({ schemaVersion: 1, data: { status: 'completed', value: { objectIds: [assetObjectId] } } });
    expect(decodeFrozenBytes(publicationWorkflowArtifactStepOutputCodec, frozenArtifactStepOutputV1))
      .toEqual({
        schemaVersion: 1,
        data: {
          status: 'completed',
          value: { assetObjectCount: 2, artifactSha256: 'a'.repeat(64), byteLength: 512 },
        },
      });
    expect(decodeFrozenBytes(
      publicationWorkflowPrepareRegistryStepOutputCodec,
      frozenPrepareRegistryStepOutputV1,
    )).toEqual({
      schemaVersion: 1,
      data: {
        status: 'completed',
        value: {
          fence: { ...input, generation, workflowRunId },
          registryRequestId,
        },
      },
    });
  });

  it('migrates frozen v1 Registry publication outputs to the v2 reader shape', () => {
    const failed = decodeFrozenBytes(
      publicationWorkflowPublishRegistryStepOutputCodec,
      frozenPublishRegistryStepOutputV1Failed,
    );
    expect(failed.schemaVersion).toBe(2);
    expect(failed.data.status).toBe('failed');
    // The shipped v1 writer could not express a Registry wait result.
    expect(publicationWorkflowPublishRegistryStepOutputCodec.safeDecode({
      schemaVersion: 1,
      data: { status: 'waiting', retryAfterMs: 60_000 },
    }).success).toBe(false);

    const waiting = decodeFrozenBytes(
      publicationWorkflowPublishRegistryStepOutputCodec,
      frozenPublishRegistryStepOutputV2Waiting,
    );
    expect(waiting.schemaVersion).toBe(2);
    expect(waiting.data).toEqual({ status: 'waiting', retryAfterMs: 60_000 });
  });

  it('migrates frozen v1 failure-record acknowledgements and reads current wait bytes', () => {
    const recovered = decodeFrozenBytes(
      publicationWorkflowFailureRecordStepResultCodec,
      frozenFailureRecordStepResultV1Recovered,
    );
    expect(recovered.schemaVersion).toBe(2);
    expect(recovered.data).toEqual({
      status: 'recovered_succeeded',
      value: { releaseId: frozenReleaseId, changed: true, recovery: 'recovered' },
    });

    const waiting = decodeFrozenBytes(
      publicationWorkflowFailureRecordStepResultCodec,
      frozenFailureRecordStepResultV2Waiting,
    );
    expect(waiting.schemaVersion).toBe(2);
    expect(waiting.data).toEqual({ status: 'waiting', retryAfterMs: 60_000 });
  });

  it('reads shipped frozen v1 workflow result bytes', () => {
    const decoded = decodeFrozenBytes(publicationWorkflowResultCodec, frozenWorkflowResultV1Succeeded);
    expect(decoded.schemaVersion).toBe(1);
    const succeeded = decoded.data;
    if (succeeded.status !== 'succeeded') {
      throw new Error('Frozen result bytes must decode to a succeeded workflow result');
    }
    expect(succeeded.releaseId).toBe(frozenReleaseId);
  });
});
