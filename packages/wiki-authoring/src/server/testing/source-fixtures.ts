import 'server-only';

import { randomUUID } from 'node:crypto';

import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';

import { selectGeneratedWikiEntryRevision, type WikiGeneratedRevisionInput } from '../entry-revisions';
import { recordWikiGenerationRun, settleWikiGenerationEntries, type WikiGenerationEntrySettlement } from '../generation-runs';

/** Drive a fixture through the same run, selection and settlement boundary as a generation lane. */
export async function generateWikiFixture(
  database: WorkshopDatabase,
  input: WikiGeneratedRevisionInput,
  operator: string,
) {
  const { runId, entryId, releaseId, model, writingRuleRevision, rewrite } = input;
  await recordWikiGenerationRun(database, {
    runId, releaseId, origin: { trigger: 'manual', actorProfileId: operator, retryOfRunId: null },
    scope: 'entries', rewrite: rewrite ?? false, fallback: false, model, sdkRevision: writingRuleRevision,
    lanes: [[entryId]], skipped: [],
  });
  const outcome = await selectGeneratedWikiEntryRevision(database, input);
  let result: WikiGenerationEntrySettlement;
  if (outcome.status === 'selected') {
    result = { entryId, status: 'selected', revisionId: outcome.revision.revisionId };
  } else if (outcome.status === 'superseded') {
    result = { entryId, ...outcome };
  } else {
    result = { entryId, status: 'failed', reason: outcome.status === 'rejected' ? outcome.reason : 'not_found' };
  }
  await settleWikiGenerationEntries(database, runId, [result]);
  return outcome;
}

/** The raw query surface of the PGlite test database these fixtures write through. */
type FixtureDatabase = Readonly<{
  database: Readonly<{
    query(sql: string, parameters?: unknown[]): Promise<Readonly<{ rows: unknown[] }>>;
  }>;
}>;

/**
 * Workshop source rows for Wiki tests. Call the inserts inside
 * `withReplicaFixtureWrites`: they write only the columns these tests read.
 */
export function wikiSourceFixtures(testDatabase: FixtureDatabase) {
  const profileId = randomUUID();

  function query(sql: string, parameters: unknown[] = []) {
    return testDatabase.database.query(sql, parameters);
  }

  /** A real profile row, for operations that run with foreign keys enforced. */
  async function insertProfile(name = 'Editor'): Promise<string> {
    const id = randomUUID();
    await query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id, last_known_username,
        last_known_display_name, public_display_name
      ) values ($1, $2, $3, $4, $4, $4)
    `, [id, `subject-${id}`, `publisher-${id}`, name]);
    return id;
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
    options: {
      yanked?: boolean;
      kind?: 'worldbook' | 'character' | 'regex';
      /**
       * Each entry's content hash by entry ID. An entry without one gets a hash
       * of its own, so by default every release changes every entry.
       */
      contentHashes?: Readonly<Record<string, string>>;
      /**
       * Entries the release declares as replacements of another owner's
       * entry: no order or default switch of their own, and no Wiki document.
       */
      replacements?: readonly string[];
    } = {},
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
    const kind = options.kind ?? 'worldbook';
    const directory = kind === 'regex' ? 'regex' : `${kind}s`;
    for (const entryId of options.replacements ?? []) {
      await query(`
        insert into workshop_package_release_entries (
          release_id, package_record_id, entry_id, kind, operation, target_owner_id, target_entry_id,
          archive_path, content_hash, byte_length
        ) values ($1, $2, $3, $4, 'replace', 'daoyuan.core', $5, $6, $7, 1)
      `, [
        releaseId, packageRecordId, entryId, kind, `daoyuan.${kind}.target`,
        `${directory}/entry_${entryId}.json`, `hash-${releaseId}-${entryId}`,
      ]);
    }
    for (const [ordinal, entryId] of entryIds.entries()) {
      await query(`
        insert into workshop_package_release_entries (
          release_id, package_record_id, entry_id, kind, order_group, ordinal,
          archive_path, default_enabled, content_hash, byte_length
        ) values ($1, $2, $3, $4, $5, $6, $7, true, $8, 1)
      `, [
        releaseId, packageRecordId, entryId, kind, kind === 'regex' ? 'regex' : 'worldbook',
        ordinal, `${directory}/entry_${entryId}.json`,
        options.contentHashes?.[entryId] ?? `hash-${releaseId}-${entryId}`,
      ]);
    }
    return releaseId;
  }

  /** A published image of a release; its URL ends in the image's hash. */
  async function insertReleaseImage(releaseId: string, path: string, sha256: string, assetId: string = randomUUID()): Promise<void> {
    const objectId = randomUUID();
    await query(`
      insert into workshop_release_publication_objects (
        object_id, release_publication_id, ordinal, build_plan_hash, object_inventory_hash,
        package_record_id, version, kind, asset_id, environment, store_identity, public_origin,
        pathname, blob_id, sha256, byte_length, normalizer_version, mime_type, width, height,
        blur_data_url, status, url, download_url, etag, content_type, updated_by_attempt_id,
        created_at, updated_at, written_at, verified_at
      ) select
        $1, release_publication_id, (select count(*) from workshop_release_publication_objects), 'hash', 'hash',
        package_record_id, version, 'asset', $2, 'preview', 'workshop-preview-blob-public', 'https://blob.example',
        'packages/' || package_record_id || '/assets/' || $3::text || '.webp', 'sha256:' || $3::text, $3, 1,
        'static-lossless-webp-v3', 'image/webp', 600, 800, 'data:image/webp;base64,AAAA', 'verified',
        'https://blob.example/' || $3::text, 'https://blob.example/' || $3::text, 'etag', 'image/webp', $4,
        $5, $5, $5, $5
      from workshop_package_releases where release_id = $6
    `, [objectId, assetId, sha256, randomUUID(), '2026-02-01T00:00:00.000Z', releaseId]);
    await query(`
      insert into workshop_package_release_assets (release_id, package_record_id, asset_id, object_id, label, virtual_path)
      select release_id, package_record_id, $2, $3, 'Image', $4 from workshop_package_releases where release_id = $1
    `, [releaseId, assetId, objectId, path]);
  }

  async function insertEntry(packageRecordId: string): Promise<string> {
    const entryId = randomUUID();
    await query(
      'insert into workshop_package_entry_identities (entry_id, package_record_id) values ($1, $2)',
      [entryId, packageRecordId],
    );
    return entryId;
  }

  /** Selects a new human revision as the entry's head, with a placeholder document. */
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

  return { query, insertProfile, insertPackage, insertRelease, insertReleaseImage, insertEntry, selectRevision };
}

export type WikiSourceFixtures = ReturnType<typeof wikiSourceFixtures>;
