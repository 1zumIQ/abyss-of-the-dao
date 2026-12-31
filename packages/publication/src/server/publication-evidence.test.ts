import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as schema from '@daoyuan/database/workshop/schema';

import {
  latestPublicationAttemptSubquery,
  publicationEvidenceSelection,
  releasePublicationEvidenceSubquery,
} from './publication-evidence';

describe('Publication evidence driver values', () => {
  it('decodes a derived PostgreSQL timestamp as a Date', async () => {
    const client = new Client();
    vi.spyOn(client, 'query').mockResolvedValueOnce({
      rows: [['2026-08-27T03:04:05.678Z']],
    } as never);
    const database = drizzle(client, { schema });
    const transaction = database as unknown as WorkshopDatabaseTransaction;
    const publications = releasePublicationEvidenceSubquery(transaction);
    const latestAttempt = latestPublicationAttemptSubquery(transaction, sql`(${'01890d57-02d8-7cc1-98a1-123456789ab2'})`);
    const selection = publicationEvidenceSelection(publications, latestAttempt);

    await expect(database.select({
      activityUpdatedAt: selection.publicationActivityUpdatedAt,
    }).from(publications)).resolves.toEqual([{
      activityUpdatedAt: new Date('2026-08-27T03:04:05.678Z'),
    }]);
  });
});
