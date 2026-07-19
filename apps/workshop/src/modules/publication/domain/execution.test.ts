import { describe, expect, it } from '@jest/globals';

import {
  publicationWorkflowFailureAddressSchemaV1,
  publicationWorkflowFailureRecordSchemaV1,
  publicationWorkflowArtifactStepOutputCodec,
  publicationWorkflowAssetStepOutputCodec,
  publicationWorkflowClaimedStepInputCodec,
  publicationWorkflowClaimStepOutputCodec,
  publicationWorkflowFailureRecordStepResultCodec,
  publicationWorkflowFailureStepInputCodec,
  publicationWorkflowFinalizeStepOutputCodec,
  publicationWorkflowInputCodec,
  publicationWorkflowPlanStepOutputCodec,
  publicationWorkflowResultCodec,
  publicationWorkflowResultDataSchemaV1,
  publicationWorkflowStepOutcomeSchema,
} from './execution';

const input = Object.freeze({
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
});
const generation = 7;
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

function expectDurableStepOutputContract<Data>(
  codec: TestEnvelopeCodec<Data>,
  legacyOutcome: Data,
): void {
  const legacySnapshot = structuredClone(legacyOutcome);
  const encoded = codec.encode(legacyOutcome);
  expect(encoded).toEqual({ schemaVersion: 1, data: legacyOutcome });
  expect(codec.decode({
    ...encoded,
    resumeRootField: 'ignored',
    data: { ...encoded.data, resumeDataField: 'ignored' },
  })).toEqual(encoded);
  expect(codec.decode(legacyOutcome)).toEqual(encoded);
  expect(legacyOutcome).toEqual(legacySnapshot);
  expect(() => codec.decode({ schemaVersion: 2, data: legacyOutcome })).toThrow();
  expect(() => codec.decode({ schemaVersion: 1, data: { status: 'unknown' } })).toThrow();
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

  it('migrates V0 claimed-step arguments and writes one current envelope', () => {
    const legacyArguments = Object.freeze([input, generation] as const);
    expect(publicationWorkflowClaimedStepInputCodec.decode(legacyArguments)).toEqual({
      schemaVersion: 1,
      data: { ...input, generation },
    });
    expect(legacyArguments).toEqual([input, generation]);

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

  it('migrates V0 failure-step arguments while keeping failures strict', () => {
    const legacyArguments = Object.freeze([input, generation, safeFailure] as const);
    expect(publicationWorkflowFailureStepInputCodec.decode(legacyArguments)).toEqual({
      schemaVersion: 1,
      data: { ...input, generation, failure: safeFailure },
    });
    expect(legacyArguments).toEqual([input, generation, safeFailure]);

    const encoded = publicationWorkflowFailureStepInputCodec.encode({
      ...input,
      generation,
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
    expect(publicationWorkflowFailureRecordSchemaV1.parse({
      address,
      failure: {
        code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'Publication infrastructure is temporarily unavailable',
      },
    }).address.generation).toBeNull();
    expect(() => publicationWorkflowFailureRecordSchemaV1.parse({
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
    expect(() => publicationWorkflowFailureRecordSchemaV1.parse({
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

  it('versions every durable step outcome and migrates V0 plain results', () => {
    expectDurableStepOutputContract(publicationWorkflowClaimStepOutputCodec, {
      status: 'completed',
      value: { status: 'acquired', generation },
    });
    expectDurableStepOutputContract(publicationWorkflowPlanStepOutputCodec, {
      status: 'completed',
      value: { assetObjectCount: 2 },
    });
    expectDurableStepOutputContract(publicationWorkflowAssetStepOutputCodec, {
      status: 'completed',
      value: { verifiedCount: 2 },
    });
    expectDurableStepOutputContract(publicationWorkflowArtifactStepOutputCodec, {
      status: 'completed',
      value: { artifactSha256: 'a'.repeat(64), byteLength: 512 },
    });
    expectDurableStepOutputContract(publicationWorkflowFinalizeStepOutputCodec, {
      status: 'completed',
      value: {
        releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
        changed: true,
      },
    });
  });

  it('versions failure-record acknowledgements and migrates V0 void results', () => {
    const encoded = publicationWorkflowFailureRecordStepResultCodec.encode({
      recorded: true,
    });
    expect(encoded).toEqual({ schemaVersion: 1, data: { recorded: true } });
    expect(publicationWorkflowFailureRecordStepResultCodec.decode(undefined)).toEqual(encoded);
    expect(publicationWorkflowFailureRecordStepResultCodec.decode({
      ...encoded,
      resumeRootField: 'ignored',
      data: { ...encoded.data, resumeDataField: 'ignored' },
    })).toEqual(encoded);
    expect(() => publicationWorkflowFailureRecordStepResultCodec.decode({
      schemaVersion: 2,
      data: { recorded: true },
    })).toThrow();
  });

  it('writes current final-result envelopes and migrates V0 plain results', () => {
    const terminal = {
      status: 'terminal',
      publicationStatus: 'terminated' as const,
    };
    expect(publicationWorkflowResultCodec.decode(terminal)).toEqual({
      schemaVersion: 1,
      data: terminal,
    });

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
    expect(publicationWorkflowResultCodec.decode(succeeded)).toEqual(encoded);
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
