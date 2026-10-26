import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as schema from '@daoyuan/database/workshop/schema';
import { workshopReleasePublications } from '@daoyuan/database/workshop/schema';

import {
  authoringPublicationEvidenceSelection,
  latestAuthoringPublicationAttemptSubquery,
  projectAuthoringPublication,
} from './publication-read-evidence';

describe('Authoring publication evidence driver values', () => {
  it.each(['decoder', 'lineage'] as const)('preserves publication identity for %s failures', (source) => {
    const releasePublicationId = '019b1022-8a8e-7a86-96e8-3d458ac39101';
    expect(() => projectAuthoringPublication({
      releasePublicationId,
      publicationVersion: '1.0.0',
      publicationStatus: 'pending',
      publicationLeaseGeneration: 0,
      publicationActiveAttemptId: null,
      publicationActiveWorkflowRunId: null,
      publicationLeaseExpired: null,
      publicationRetryAvailableAt: null,
      publicationCreatedAt: new Date('2026-08-20T00:00:00Z'),
      publicationActivityUpdatedAt: new Date('2026-08-20T00:01:00Z'),
      attemptId: source === 'lineage' ? null : '019b1022-8a8e-7a86-96e8-3d458ac39102',
      attemptStatus: 'failed',
      attemptGeneration: null,
      attemptWorkflowRunId: null,
      attemptFailureEnvelope: { schemaVersion: 1, data: {} },
      attemptFailureHash: '0'.repeat(64),
    })).toThrow(expect.objectContaining({
      code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED',
      releasePublicationId,
      ...(source === 'decoder' ? { cause: expect.any(Error) } : {}),
    }));
  });

  it('decodes a derived PostgreSQL timestamp as a Date', async () => {
    const client = new Client();
    vi.spyOn(client, 'query').mockResolvedValueOnce({
      rows: [['2026-08-27T03:04:05.678Z']],
    } as never);
    const database = drizzle(client, { schema });
    const transaction = database as unknown as WorkshopDatabaseTransaction;
    const latestAttempt = latestAuthoringPublicationAttemptSubquery(transaction);
    const selection = authoringPublicationEvidenceSelection(latestAttempt);

    await expect(database.select({
      activityUpdatedAt: selection.publicationActivityUpdatedAt,
    }).from(workshopReleasePublications)).resolves.toEqual([{
      activityUpdatedAt: new Date('2026-08-27T03:04:05.678Z'),
    }]);
  });
});
