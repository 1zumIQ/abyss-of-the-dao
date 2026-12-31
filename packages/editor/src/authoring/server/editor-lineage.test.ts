import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { publicationFailureCodec } from '@daoyuan/publication/domain/shared';
import { reviewDecisionDetailsCodec } from '@daoyuan/review/domain';

import { verifyEditorLineage, type EditorLineageRow } from './editor-lineage';

const failureDecodes = vi.hoisted(() => ({ count: 0 }));

vi.mock('@daoyuan/publication/server/canonical', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@daoyuan/publication/server/canonical')>();
  return {
    ...actual,
    decodeOptionalPersistedPublicationFailure: (
      ...args: Parameters<typeof actual.decodeOptionalPersistedPublicationFailure>
    ) => {
      failureDecodes.count += 1;
      return actual.decodeOptionalPersistedPublicationFailure(...args);
    },
  };
});

const ids = {
  submission: '019b1022-8a8e-7a86-96e8-3d458ac39201',
  decision: '019b1022-8a8e-7a86-96e8-3d458ac39202',
  publication: '019b1022-8a8e-7a86-96e8-3d458ac39203',
  attempt: '019b1022-8a8e-7a86-96e8-3d458ac39204',
} as const;

const approval = reviewDecisionDetailsCodec.encode({ outcome: 'approved', note: null });
const rejection = reviewDecisionDetailsCodec.encode({
  outcome: 'rejected',
  reason: 'The README needs a summary.',
  feedback: [],
});
const failure = publicationFailureCodec.encode({
  code: 'PUBLICATION_WORKFLOW_START_FAILED',
  classification: 'workflow_start',
  retryable: true,
  safeMessage: 'The publication workflow could not be started',
});

const noEvidence: EditorLineageRow = {
  workflowStatus: 'draft',
  submissionId: null,
  revisedFromSubmissionId: null,
  decisionId: null,
  decisionOutcome: null,
  decisionDetailsEnvelope: null,
  decisionDetailsHash: null,
  decidedAt: null,
  revisedSubmissionId: null,
  revisedDecisionId: null,
  revisedDecisionOutcome: null,
  revisedDecisionDetailsEnvelope: null,
  revisedDecisionDetailsHash: null,
  revisedDecidedAt: null,
  releasePublicationId: null,
  publicationVersion: null,
  publicationStatus: null,
  publicationActiveAttemptId: null,
  publicationCreatedAt: null,
  publicationActivityUpdatedAt: null,
  attemptId: null,
  attemptStatus: null,
  attemptFailureEnvelope: null,
  attemptFailureHash: null,
};

function decided(outcome: 'approved' | 'rejected', details: unknown): EditorLineageRow {
  return {
    ...noEvidence,
    workflowStatus: outcome,
    submissionId: ids.submission,
    decisionId: ids.decision,
    decisionOutcome: outcome,
    decisionDetailsEnvelope: details,
    decisionDetailsHash: canonicalJsonSha256(details),
    decidedAt: new Date('2026-08-20T00:00:00Z'),
  };
}

function published(
  workflowStatus: 'approved' | 'published',
  publicationStatus: 'pending' | 'running' | 'failed' | 'succeeded',
  attempt: Readonly<{
    status: 'pending' | 'running' | 'failed' | 'succeeded';
    failureHash?: string;
  }> = { status: publicationStatus },
): EditorLineageRow {
  const failed = attempt.status === 'failed';
  return {
    ...decided('approved', approval),
    workflowStatus,
    releasePublicationId: ids.publication,
    publicationVersion: '1.0.0',
    publicationStatus,
    publicationActiveAttemptId: attempt.status === 'running' ? ids.attempt : null,
    publicationCreatedAt: new Date('2026-08-20T00:01:00Z'),
    publicationActivityUpdatedAt: new Date('2026-08-20T00:02:00Z'),
    attemptId: ids.attempt,
    attemptStatus: attempt.status,
    attemptFailureEnvelope: failed ? failure : null,
    attemptFailureHash: failed ? attempt.failureHash ?? canonicalJsonSha256(failure) : null,
  };
}

beforeEach(() => {
  failureDecodes.count = 0;
});

describe('editor lineage verification', () => {
  it.each([
    ['approved', 'pending', 'approved'],
    ['approved', 'running', 'publishing'],
    ['approved', 'failed', 'publish_failed'],
    ['published', 'succeeded', 'published'],
  ] as const)('carries the %s workflow with a %s publication as %s', (workflowStatus, status, stage) => {
    const lineage = verifyEditorLineage(published(workflowStatus, status));

    expect(lineage).toMatchObject({
      stage,
      rejection: undefined,
      publication: { releasePublicationId: ids.publication, version: '1.0.0' },
    });
  });

  it('verifies a failed publication attempt once and carries its failure', () => {
    const lineage = verifyEditorLineage(published('approved', 'failed'));

    expect(lineage.publication).toMatchObject({
      status: 'failed',
      failure: { code: 'PUBLICATION_WORKFLOW_START_FAILED', retryable: true },
    });
    expect(failureDecodes.count).toBe(1);
  });

  it('rejects a publication failure whose bytes do not match its hash', () => {
    expect(() => verifyEditorLineage(published('approved', 'failed', {
      status: 'failed', failureHash: '0'.repeat(64),
    }))).toThrow(expect.objectContaining({
      code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED',
      releasePublicationId: ids.publication,
    }));
  });

  it.each([
    ['published', 'failed'],
    ['approved', 'succeeded'],
  ] as const)('rejects a %s workflow with a %s publication', (workflowStatus, status) => {
    expect(() => verifyEditorLineage(published(workflowStatus, status)))
      .toThrow(expect.objectContaining({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' }));
  });

  it('rejects an approved workflow whose decision details do not match their hash', () => {
    expect(() => verifyEditorLineage({
      ...published('approved', 'pending'),
      decisionDetailsHash: '0'.repeat(64),
    })).toThrow(expect.objectContaining({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' }));
  });

  it('decodes the rejection of a rejected workflow without a publication', () => {
    expect(verifyEditorLineage(decided('rejected', rejection))).toEqual({
      stage: 'rejected',
      rejection: { reason: 'The README needs a summary.', feedback: [] },
      publication: null,
    });
  });

  it('rejects a rejected workflow that carries a publication', () => {
    expect(() => verifyEditorLineage({
      ...published('approved', 'pending'),
      workflowStatus: 'rejected',
      decisionOutcome: 'rejected',
      decisionDetailsEnvelope: rejection,
      decisionDetailsHash: canonicalJsonSha256(rejection),
    })).toThrow(expect.objectContaining({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' }));
  });
});
