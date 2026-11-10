import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createWorkshopPGliteTestDatabase,
  withReplicaFixtureWrites,
} from '@daoyuan/database/testing/workshop/pglite';

import { readWikiPublicationSelections } from '@daoyuan/wiki-authoring/server/publication-source';

type TestDatabase = Awaited<ReturnType<typeof createWorkshopPGliteTestDatabase>>;

let testDatabase: TestDatabase;
const profileId = randomUUID();

function query(sql: string, parameters: unknown[] = []) {
  return testDatabase.database.query(sql, parameters);
}

async function insertPackage(slug: string, options: { withdrawn?: boolean } = {}): Promise<string> {
  const packageRecordId = randomUUID();
  await query(`
    insert into workshop_packages (
      package_record_id, type, slug, created_by_profile_id, first_published_at,
      deleted_at, deleted_by_profile_id, availability_revision,
      created_at, availability_updated_at, updated_at
    ) values ($1, 'dlc', $2, $3, $4, $5, $6, $7, $4, $4, $4)
  `, [
    packageRecordId, slug, profileId, '2026-01-01T00:00:00.000Z',
    options.withdrawn ? '2026-01-01T00:00:00.000Z' : null,
    options.withdrawn ? profileId : null,
    options.withdrawn ? 1 : 0,
  ]);
  return packageRecordId;
}

async function insertRelease(
  packageRecordId: string,
  version: string,
  entryIds: readonly string[],
  options: { yanked?: boolean } = {},
): Promise<string> {
  const releaseId = randomUUID();
  await query(`
    insert into workshop_package_releases (
      release_id, release_publication_id, build_id, package_record_id,
      content_hash, version, display_name, summary, tags, environment,
      manifest_envelope, manifest_hash, manifest_byte_length, signature_algorithm,
      signing_key_id, trust_domain, artifact_object_id, published_at,
      yanked_at, yanked_by_profile_id, availability_updated_at
    ) values (
      $1, $2, $3, $4, 'hash', $5, $6, 'Summary', '{}', 'preview', '{}'::jsonb,
      'hash', 1, 'Ed25519', 'key', 'preview', $7, $8, $9, $10, $8
    )
  `, [
    releaseId, randomUUID(), randomUUID(), packageRecordId, version, `Pack ${version}`,
    randomUUID(), '2026-02-01T00:00:00.000Z',
    options.yanked ? '2026-02-01T00:00:00.000Z' : null,
    options.yanked ? profileId : null,
  ]);
  for (const [ordinal, entryId] of entryIds.entries()) {
    await query(`
      insert into workshop_package_release_entries (
        release_id, package_record_id, entry_id, kind, order_group, ordinal,
        archive_path, default_enabled, content_hash, byte_length
      ) values ($1, $2, $3, 'worldbook', 'worldbook', $4, $5, true, 'hash', 1)
    `, [releaseId, packageRecordId, entryId, ordinal, `worldbooks/entry_${entryId}.json`]);
  }
  return releaseId;
}

async function insertEntry(packageRecordId: string): Promise<string> {
  const entryId = randomUUID();
  await query(
    'insert into workshop_package_entry_identities (entry_id, package_record_id) values ($1, $2)',
    [entryId, packageRecordId],
  );
  return entryId;
}

/** Selects a new human revision as the entry's head. */
async function selectRevision(
  entryId: string,
  sourceReleaseId: string,
  visibility: 'listed' | 'hidden' = 'listed',
): Promise<string> {
  const revisionId = randomUUID();
  await query(
    'insert into workshop_wiki_entries (entry_id) values ($1) on conflict do nothing',
    [entryId],
  );
  await query(`
    insert into workshop_wiki_entry_revisions (
      revision_id, entry_id, source_release_id, document, content_author,
      content_author_profile_id, actor_profile_id, visibility
    ) values ($1, $2, $3, $4::jsonb, 'human', $5, $5, $6)
  `, [revisionId, entryId, sourceReleaseId, JSON.stringify({ revisionId }), profileId, visibility]);
  await query(
    'update workshop_wiki_entries set head_revision_id = $1 where entry_id = $2',
    [revisionId, entryId],
  );
  return revisionId;
}

function read() {
  return testDatabase.execute(readWikiPublicationSelections);
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
});

afterEach(async () => {
  await testDatabase.close();
});

describe('readWikiPublicationSelections', () => {
  it('returns builtin references and the listed head of each public entry', async () => {
    const selected = await withReplicaFixtureWrites(testDatabase.database, async () => {
      await query(
        'insert into workshop_wiki_builtin_datasets (dataset_id, manifest_revision) values ($1, $2)',
        ['builtin:v55', 'a'.repeat(64)],
      );
      const packageRecordId = await insertPackage('pack');
      const entryId = await insertEntry(packageRecordId);
      const releaseId = await insertRelease(packageRecordId, '1.0.0', [entryId]);
      await selectRevision(entryId, releaseId);
      const revisionId = await selectRevision(entryId, releaseId);
      return { entryId, releaseId, revisionId };
    });

    expect(await read()).toEqual({
      builtin: [{ datasetId: 'builtin:v55', manifestRevision: 'a'.repeat(64) }],
      entries: [{
        entryId: selected.entryId,
        revisionId: selected.revisionId,
        sourceReleaseId: selected.releaseId,
        document: { revisionId: selected.revisionId },
        packageId: 'dlc:daoyuan.pack',
        packageTitle: 'Pack 1.0.0',
      }],
    });
  });

  it('keeps an entry on its older source while the highest release still contains it', async () => {
    const selected = await withReplicaFixtureWrites(testDatabase.database, async () => {
      const packageRecordId = await insertPackage('pack');
      const entryId = await insertEntry(packageRecordId);
      const sourceReleaseId = await insertRelease(packageRecordId, '1.9.0', [entryId]);
      await insertRelease(packageRecordId, '1.10.0', [entryId]);
      await selectRevision(entryId, sourceReleaseId);
      return { sourceReleaseId };
    });

    // 1.10.0 is higher than 1.9.0 by SemVer, not by text order.
    expect((await read()).entries).toMatchObject([
      { sourceReleaseId: selected.sourceReleaseId, packageTitle: 'Pack 1.10.0' },
    ]);
  });

  it('excludes hidden, removed, yanked-source and withdrawn entries', async () => {
    const kept = await withReplicaFixtureWrites(testDatabase.database, async () => {
      const packageRecordId = await insertPackage('pack');
      const [listed, hidden, removed, yankedSource] = await Promise.all(
        [1, 2, 3, 4].map(() => insertEntry(packageRecordId)),
      ) as [string, string, string, string];
      const yanked = await insertRelease(packageRecordId, '0.9.0', [yankedSource], { yanked: true });
      const first = await insertRelease(packageRecordId, '1.0.0', [listed, hidden, removed]);
      // The highest available release drops `removed` and still carries `yankedSource`.
      await insertRelease(packageRecordId, '2.0.0', [listed, hidden, yankedSource]);
      // A yanked release is never the highest available one.
      await insertRelease(packageRecordId, '3.0.0', [removed], { yanked: true });
      await selectRevision(listed, first);
      await selectRevision(hidden, first, 'hidden');
      await selectRevision(removed, first);
      await selectRevision(yankedSource, yanked);

      const withdrawn = await insertPackage('withdrawn', { withdrawn: true });
      const withdrawnEntry = await insertEntry(withdrawn);
      await selectRevision(withdrawnEntry, await insertRelease(withdrawn, '1.0.0', [withdrawnEntry]));
      return listed;
    });

    expect((await read()).entries.map(({ entryId }) => entryId)).toEqual([kept]);
  });

  it('returns no entry of a package whose releases are all yanked', async () => {
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      const packageRecordId = await insertPackage('pack');
      const entryId = await insertEntry(packageRecordId);
      const source = await insertRelease(packageRecordId, '1.0.0', [entryId], { yanked: true });
      await selectRevision(entryId, source);
    });

    expect(await read()).toEqual({ builtin: [], entries: [] });
  });
});
