import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { WorkshopRebaselineError } from './rebaseline-errors';
import {
  readWorkshopRebaselineUploadGrantExpiresAt,
} from './rebaseline-operator';

let database: PGlite;

async function createUploadIntentTable(column: string): Promise<void> {
  await database.exec(`
CREATE TABLE workshop_image_upload_intents (
  ${column}
)
`);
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

beforeAll(async () => {
  database = new PGlite();
  await database.waitReady;
});

beforeEach(async () => {
  await database.exec('DROP TABLE IF EXISTS workshop_image_upload_intents');
});

afterAll(async () => {
  await database.close();
});

describe('Workshop rebaseline upload drain', () => {
  it('waits for the latest current upload deadline', async () => {
    await createUploadIntentTable(
      'upload_deadline_at timestamptz NOT NULL',
    );
    await database.exec(`
INSERT INTO workshop_image_upload_intents (upload_deadline_at)
VALUES ('2030-01-01T00:01:00Z'), ('2030-01-01T00:03:00Z')
`);

    await expect(readWorkshopRebaselineUploadGrantExpiresAt(
      session(database),
    )).resolves.toBe(Date.parse('2030-01-01T00:03:00Z'));
  });

  it('rejects the discarded upload-token expiry lineage', async () => {
    await createUploadIntentTable(
      'upload_token_expires_at timestamptz NOT NULL',
    );
    await database.exec(`
INSERT INTO workshop_image_upload_intents (upload_token_expires_at)
VALUES ('2030-01-01T00:02:00Z')
`);

    const failure = await readWorkshopRebaselineUploadGrantExpiresAt(
      session(database),
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WorkshopRebaselineError);
    expect(failure).toMatchObject({
      code: 'UPLOAD_GRANT_EXPIRY_SCHEMA_INVALID',
      mutationPerformed: false,
    });
  });

  it('uses only the current upload deadline when legacy bytes coexist', async () => {
    await createUploadIntentTable(`
upload_deadline_at timestamptz NOT NULL,
upload_token_expires_at timestamptz NOT NULL
`);
    await database.exec(`
INSERT INTO workshop_image_upload_intents (
  upload_deadline_at,
  upload_token_expires_at
)
VALUES ('2030-01-01T00:03:00Z', '2030-01-01T00:02:00Z')
`);

    await expect(readWorkshopRebaselineUploadGrantExpiresAt(
      session(database),
    )).resolves.toBe(Date.parse('2030-01-01T00:03:00Z'));
  });

  it.each([
    ['no current expiry column', 'created_at timestamptz NOT NULL'],
    ['a parseable but incorrectly typed column', 'upload_deadline_at text NOT NULL'],
    ['a nullable expiry column', 'upload_deadline_at timestamptz'],
  ])('fails closed for %s', async (_case, column) => {
    await createUploadIntentTable(column);

    const failure = await readWorkshopRebaselineUploadGrantExpiresAt(
      session(database),
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WorkshopRebaselineError);
    expect(failure).toMatchObject({
      code: 'UPLOAD_GRANT_EXPIRY_SCHEMA_INVALID',
      mutationPerformed: false,
    });
  });
});
