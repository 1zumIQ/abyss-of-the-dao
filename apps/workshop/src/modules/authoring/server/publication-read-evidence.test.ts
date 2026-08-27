import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import * as schema from '@/platform/database/schema';
import { workshopReleasePublications } from '@/platform/database/schema/publication';

import {
  authoringPublicationEvidenceSelection,
  latestAuthoringPublicationAttemptSubquery,
} from './publication-read-evidence';

describe('Authoring publication evidence driver values', () => {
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
