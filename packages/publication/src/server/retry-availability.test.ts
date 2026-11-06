import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { workshopReleasePublications } from '@daoyuan/database/workshop/schema';

import { publicationRetryAvailableAt } from './retry-availability';

const succeededPublication = '019b1022-8a8e-7a86-96e8-3d458ac38101';
const pendingPublication = '019b1022-8a8e-7a86-96e8-3d458ac38102';
let database: PGlite;

beforeEach(async () => {
  database = new PGlite();
  // Only the columns read by the real retry query are needed for this fixture.
  await database.exec(`
    create table workshop_release_publications (
      release_publication_id uuid primary key, status text not null
    );
    create table workshop_registry_publication_requests (
      release_publication_id uuid, status text, lease_expires_at timestamptz
    );
    create table workshop_publication_attempts (
      release_publication_id uuid, status text,
      dispatch_lease_expires_at timestamptz, workflow_run_id text,
      dispatch_acknowledged_at timestamptz
    );
  `);
  await database.query(`
    insert into workshop_release_publications values ($1, 'succeeded'), ($2, 'pending');
  `, [succeededPublication, pendingPublication]);
  await database.query(`
    insert into workshop_publication_attempts (release_publication_id, status)
    values ($1, 'succeeded'), ($2, 'pending');
  `, [succeededPublication, pendingPublication]);
});

afterEach(async () => {
  await database.close();
});

async function readRetryAvailableAt(releasePublicationId: string) {
  const [row] = await drizzle(database).select({
    retryAvailableAt: publicationRetryAvailableAt(),
  }).from(workshopReleasePublications).where(eq(
    workshopReleasePublications.releasePublicationId,
    releasePublicationId,
  ));
  return row?.retryAvailableAt;
}

it.each(['registry', 'dispatch', 'handoff'] as const)(
  'isolates another publication\'s %s lease while retaining its own retry fence',
  async (blocker) => {
    if (blocker === 'registry') {
      await database.query(`
        insert into workshop_registry_publication_requests
          (release_publication_id, status, lease_expires_at)
        values ($1, 'running', statement_timestamp() + interval '5 minutes')
      `, [pendingPublication]);
    } else if (blocker === 'dispatch') {
      await database.query(`
        update workshop_publication_attempts
        set dispatch_lease_expires_at = statement_timestamp() + interval '5 minutes'
        where release_publication_id = $1
      `, [pendingPublication]);
    } else {
      await database.query(`
        update workshop_publication_attempts
        set workflow_run_id = 'pending-workflow',
          dispatch_acknowledged_at = statement_timestamp()
        where release_publication_id = $1
      `, [pendingPublication]);
    }

    await expect(readRetryAvailableAt(succeededPublication)).resolves.toBeNull();
    await expect(readRetryAvailableAt(pendingPublication)).resolves.toEqual(expect.any(String));
  },
);
