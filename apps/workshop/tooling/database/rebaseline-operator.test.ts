import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';

import { WorkshopRebaselineError } from './rebaseline-errors';
import {
  readWorkshopRebaselineUploadGrantDrainRemainingMilliseconds,
  workshopRebaselineDatabaseResetSql,
} from './rebaseline-operator';

const databases: PGlite[] = [];
const operationId = '019d3c73-b0b1-7d63-8613-5b221f97ac43';

async function createFencedDatabase(
  fenceAge: string,
  applicationSchema = '',
): Promise<PGlite> {
  const database = new PGlite();
  databases.push(database);
  await database.exec(`
CREATE SCHEMA workshop_rebaseline;
CREATE TABLE workshop_rebaseline.control (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton = true),
  payload jsonb NOT NULL,
  updated_at timestamptz NOT NULL
);
INSERT INTO workshop_rebaseline.control (singleton, payload, updated_at)
VALUES (
  true,
  '{"operationId":"${operationId}","phase":"fenced"}'::jsonb,
  statement_timestamp() - interval '${fenceAge}'
);
${applicationSchema}
`);
  return database;
}

function session(database: PGlite) {
  return Object.freeze({
    query: async (text: string, values?: readonly unknown[]) => {
      const result = await database.query(text, values === undefined
        ? undefined
        : [...values]);
      return Object.freeze({ rows: result.rows });
    },
  });
}

afterEach(async () => {
  await Promise.all(databases.splice(0).map((database) => database.close()));
});

describe('Workshop rebaseline upload drain', () => {
  it('drains from the persisted fence without reading the discarded schema', async () => {
    const database = await createFencedDatabase('0 seconds', `
CREATE TABLE workshop_image_upload_intents (
  created_at timestamptz NOT NULL,
  upload_token_expires_at timestamptz NOT NULL,
  CONSTRAINT workshop_upload_intents_ttl CHECK (
    upload_token_expires_at > created_at
    AND upload_token_expires_at <= created_at + interval '10 minutes'
  )
);
INSERT INTO workshop_image_upload_intents (
  created_at,
  upload_token_expires_at
)
VALUES (statement_timestamp(), statement_timestamp() + interval '10 minutes');
`);

    const remaining = await readWorkshopRebaselineUploadGrantDrainRemainingMilliseconds(
      session(database),
      operationId,
    );

    expect(remaining).toBeGreaterThanOrEqual(600_000);
    expect(remaining).toBeLessThanOrEqual(605_000);

    await database.exec(workshopRebaselineDatabaseResetSql);
    const table = await database.query<{ tableName: string | null }>(`
SELECT to_regclass('public.workshop_image_upload_intents')::text AS "tableName"
`);
    expect(table.rows).toEqual([{ tableName: null }]);
  });

  it('resumes the bounded drain from the persisted fence timestamp', async () => {
    const database = await createFencedDatabase('9 minutes 30 seconds');

    const remaining = await readWorkshopRebaselineUploadGrantDrainRemainingMilliseconds(
      session(database),
      operationId,
    );

    expect(remaining).toBeGreaterThanOrEqual(30_000);
    expect(remaining).toBeLessThanOrEqual(35_000);
  });

  it('fails closed when the fenced control does not belong to the operation', async () => {
    const database = await createFencedDatabase('0 seconds');

    const failure = await readWorkshopRebaselineUploadGrantDrainRemainingMilliseconds(
      session(database),
      '019d3c73-b0b1-7d63-8613-5b221f97ac44',
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WorkshopRebaselineError);
    expect(failure).toMatchObject({
      code: 'UPLOAD_GRANT_DRAIN_CONTROL_INVALID',
      mutationPerformed: false,
    });
  });
});
