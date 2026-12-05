import { describe, expect, it } from 'vitest';

import { projectAuthoringPublication } from './publication-read-evidence';

describe('Authoring publication evidence projection', () => {
  it.each(['decoder', 'lineage'] as const)('preserves publication identity for %s failures', (source) => {
    const releasePublicationId = '019b1022-8a8e-7a86-96e8-3d458ac39101';
    expect(() => projectAuthoringPublication({
      releasePublicationId,
      publicationVersion: '1.0.0',
      publicationStatus: 'pending',
      publicationActiveAttemptId: null,
      publicationCreatedAt: new Date('2026-08-20T00:00:00Z'),
      publicationActivityUpdatedAt: new Date('2026-08-20T00:01:00Z'),
      attemptId: source === 'lineage' ? null : '019b1022-8a8e-7a86-96e8-3d458ac39102',
      attemptStatus: 'failed',
      attemptFailureEnvelope: { schemaVersion: 1, data: {} },
      attemptFailureHash: '0'.repeat(64),
    })).toThrow(expect.objectContaining({
      code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED',
      releasePublicationId,
      ...(source === 'decoder' ? { cause: expect.any(Error) } : {}),
    }));
  });
});
