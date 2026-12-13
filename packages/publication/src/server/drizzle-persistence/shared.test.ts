import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as schema from '@daoyuan/database/workshop/schema';

import { readStatementTimestamp } from './shared';
import { runPromise } from '@daoyuan/effect-kit/run';

describe('Publication statement clock driver values', () => {
  it('returns a normalized ISO timestamp for a PostgreSQL driver value', async () => {
    const client = new Client();
    vi.spyOn(client, 'query').mockResolvedValueOnce({
      rows: [['2026-08-27T03:04:05.678Z']],
    } as never);
    const database = drizzle(client, { schema });

    await expect(runPromise(readStatementTimestamp(
      database as unknown as WorkshopDatabaseTransaction,
    ))).resolves.toBe('2026-08-27T03:04:05.678Z');
  });

  it('fails with a type error when the database returns no clock row', async () => {
    const client = new Client();
    vi.spyOn(client, 'query').mockResolvedValueOnce({ rows: [] } as never);
    const database = drizzle(client, { schema });

    await expect(runPromise(readStatementTimestamp(
      database as unknown as WorkshopDatabaseTransaction,
    ))).rejects.toThrow(TypeError);
  });
});
