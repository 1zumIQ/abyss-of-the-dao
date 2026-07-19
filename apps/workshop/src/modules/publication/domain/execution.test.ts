import { describe, expect, it } from '@jest/globals';

import {
  publicationWorkflowFailureAddressSchemaV1,
  publicationWorkflowFailureRecordSchemaV1,
  publicationWorkflowInputCodec,
  publicationWorkflowResultSchemaV1,
  publicationWorkflowStepOutcomeSchema,
} from './execution';

const input = Object.freeze({
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
});

describe('publication execution contracts', () => {
  it('roundtrips the current Workflow input envelope', () => {
    const encoded = publicationWorkflowInputCodec.encode(input);
    expect(encoded).toEqual({ schemaVersion: 1, data: input });
    expect(publicationWorkflowInputCodec.decode(encoded).data).toEqual(input);
  });

  it('fails closed for unknown future versions and unknown fields', () => {
    expect(() => publicationWorkflowInputCodec.decode({
      schemaVersion: 2,
      data: input,
    })).toThrow();
    expect(() => publicationWorkflowInputCodec.decode({
      schemaVersion: 1,
      data: { ...input, generation: 1 },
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

  it('keeps terminal and successful run results strict', () => {
    expect(publicationWorkflowResultSchemaV1.parse({
      status: 'terminal',
      publicationStatus: 'terminated',
    })).toEqual({ status: 'terminal', publicationStatus: 'terminated' });
    expect(() => publicationWorkflowResultSchemaV1.parse({
      status: 'terminal',
      publicationStatus: 'terminated',
      providerDetail: 'secret',
    })).toThrow();

    expect(publicationWorkflowResultSchemaV1.parse({
      status: 'succeeded',
      releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
      changed: true,
      assetObjectCount: 2,
      verifiedAssetCount: 2,
      artifactSha256: 'a'.repeat(64),
      artifactByteLength: 512,
    }).status).toBe('succeeded');
  });

  it('allows only safe persisted failures to cross a step boundary', () => {
    const schema = publicationWorkflowStepOutcomeSchema(
      publicationWorkflowResultSchemaV1,
    );
    expect(schema.parse({
      status: 'failed',
      failure: {
        code: 'PUBLICATION_BUILD_FAILED',
        classification: 'artifact_build',
        retryable: false,
        safeMessage: 'The artifact could not be built safely',
      },
    }).status).toBe('failed');
    expect(() => schema.parse({
      status: 'failed',
      failure: {
        code: 'PUBLICATION_BUILD_FAILED',
        classification: 'artifact_build',
        retryable: false,
        safeMessage: 'The artifact could not be built safely',
        rawError: 'provider credential',
      },
    })).toThrow();
  });
});
