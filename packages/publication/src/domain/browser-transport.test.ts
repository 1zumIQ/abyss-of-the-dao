import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
  retryWorkshopPublicationCommandSchemaV1,
  workshopPublicationRetryResponseSchemaV1,
  workshopPublicationStatusResponseSchemaV1,
} from './browser-transport';

const ids = Object.freeze({
  publication: '01890d57-02d8-7cc1-98a1-123456789a01',
  attempt: '01890d57-02d8-7cc1-98a1-123456789a02',
  profile: '01890d57-02d8-7cc1-98a1-123456789a03',
  clientRequest: '01890d57-02d8-7cc1-98a1-123456789a04',
});

function pendingStatus() {
  return {
    schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
    data: {
      releasePublicationId: ids.publication,
      packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.example',
      version: '1.0.0',
      status: 'pending',
      canRetry: false,
      releaseId: null,
      attemptCount: 1,
      attempts: [{
        attemptId: ids.attempt,
        reason: 'initial',
        status: 'pending',
        createdAt: '2026-07-19T01:00:00.000Z',
        startedAt: null,
        finishedAt: null,
        failure: null,
      }],
      createdAt: '2026-07-19T01:00:00.000Z',
      updatedAt: '2026-07-19T01:00:00.000Z',
    },
  } as const;
}

describe('Workshop publication HTTP contracts', () => {
  it('strips additive fields from the bounded reviewer projection', () => {
    expect(workshopPublicationStatusResponseSchemaV1.parse(pendingStatus()))
      .toEqual(pendingStatus());
    expect(workshopPublicationStatusResponseSchemaV1.parse({
      ...pendingStatus(),
      additiveEnvelopeField: true,
      data: {
        ...pendingStatus().data,
        leaseGeneration: 1,
        pathname: 'packages/private/release/artifact.dymod',
        attempts: [{
          ...pendingStatus().data.attempts[0],
          initiatedByProfileId: ids.profile,
          workflowRunId: 'private-workflow-run-id',
        }],
      },
    })).toEqual(pendingStatus());
  });

  it('strips additive fields from nested failure projections', () => {
    const attempt = pendingStatus().data.attempts[0];
    const failed = {
      ...pendingStatus(),
      data: {
        ...pendingStatus().data,
        status: 'failed',
        canRetry: false,
        attempts: [{
          ...attempt,
          status: 'failed',
          finishedAt: attempt.createdAt,
          failure: {
            code: 'PUBLICATION_BUILD_FAILED',
            classification: 'artifact_build',
            retryable: false,
            safeMessage: 'The artifact build failed',
          },
        }],
      },
    } as const;

    expect(workshopPublicationStatusResponseSchemaV1.parse({
      ...failed,
      data: {
        ...failed.data,
        attempts: [{
          ...failed.data.attempts[0],
          failure: {
            ...failed.data.attempts[0].failure,
            privatePathname: 'packages/private/artifact.dymod',
          },
        }],
      },
    })).toEqual(failed);
  });

  it('enforces terminal release identity and retry state invariants', () => {
    expect(workshopPublicationStatusResponseSchemaV1.safeParse({
      ...pendingStatus(),
      data: {
        ...pendingStatus().data,
        status: 'running',
        canRetry: true,
      },
    }).success).toBe(false);
    expect(workshopPublicationStatusResponseSchemaV1.safeParse({
      ...pendingStatus(),
      data: {
        ...pendingStatus().data,
        status: 'succeeded',
        canRetry: false,
        releaseId: null,
      },
    }).success).toBe(false);
    expect(workshopPublicationStatusResponseSchemaV1.safeParse({
      ...pendingStatus(),
      data: {
        ...pendingStatus().data,
        status: 'succeeded',
        canRetry: true,
        releaseId: ids.attempt,
      },
    }).success).toBe(false);

  });

  it('requires canonical unique attempt summaries and rejects future envelopes', () => {
    const duplicateAttempt = pendingStatus().data.attempts[0];
    expect(workshopPublicationStatusResponseSchemaV1.safeParse({
      ...pendingStatus(),
      data: {
        ...pendingStatus().data,
        attemptCount: 2,
        attempts: [duplicateAttempt, duplicateAttempt],
      },
    }).success).toBe(false);
    expect(workshopPublicationStatusResponseSchemaV1.safeParse({
      ...pendingStatus(),
      schemaVersion: 99,
    }).success).toBe(false);
  });

  it('names the terminal attempt a recovery acknowledges', () => {
    expect(retryWorkshopPublicationCommandSchemaV1.parse({
      schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
      data: { clientRequestId: ids.clientRequest, terminalAttemptId: ids.attempt },
    }).data).toEqual({ clientRequestId: ids.clientRequest, terminalAttemptId: ids.attempt });
    expect(retryWorkshopPublicationCommandSchemaV1.safeParse({
      schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
      data: { clientRequestId: ids.clientRequest, terminalAttemptId: 'latest' },
    }).success).toBe(false);
  });

  it('binds a manual retry to a versioned UUIDv7 idempotency command', () => {
    expect(retryWorkshopPublicationCommandSchemaV1.parse({
      schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
      data: {
        clientRequestId: ids.clientRequest,
      },
    })).toEqual({
      schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
      data: {
        clientRequestId: ids.clientRequest,
      },
    });
    expect(retryWorkshopPublicationCommandSchemaV1.parse({
      schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
      additiveEnvelopeField: true,
      data: {
        clientRequestId: ids.clientRequest,
        force: true,
      },
    })).toEqual({
      schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
      data: {
        clientRequestId: ids.clientRequest,
      },
    });

    expect(workshopPublicationRetryResponseSchemaV1.parse({
      schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
      data: {
        releasePublicationId: ids.publication,
        attemptId: ids.clientRequest,
        changed: false,
      },
    })).toEqual({
      schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
      data: {
        releasePublicationId: ids.publication,
        attemptId: ids.clientRequest,
        changed: false,
      },
    });
  });
});
