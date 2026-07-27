import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../drizzle',
);
const migrations = readMigrationFiles({ migrationsFolder });
const reviewQueueMigrations = [
  1_785_151_624_956,
  1_785_151_625_956,
  1_785_151_626_956,
  1_785_151_627_956,
].map((folderMillis) =>
  migrations.find((migration) => migration.folderMillis === folderMillis));

if (reviewQueueMigrations.some((migration) => migration === undefined)) {
  throw new Error('Review queue projection phase lineage is incomplete');
}

const ids = {
  submission: '019b1022-8a8e-7a86-96e8-3d458ac39901',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac39902',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac39903',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac39904',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac39905',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac39906',
  profile: '019b1022-8a8e-7a86-96e8-3d458ac39907',
} as const;
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const hash = 'a'.repeat(64);
const legacyContent = {
  schemaVersion: 1,
  data: {
    package: {
      type: 'mod',
      id: packageId,
      name: `${publisherId}.snow`,
      version: '1.2.3',
      displayName: 'Snow',
      publisherId,
    },
  },
} as const;

let database: PGlite;

async function applyMigration(
  migration: (typeof migrations)[number],
): Promise<void> {
  await database.exec('begin');
  try {
    for (const statement of migration.sql) {
      if (statement.trim().length > 0) await database.exec(statement);
    }
    await database.exec('commit');
  } catch (error) {
    await database.exec('rollback');
    throw error;
  }
}

async function insertLegacySubmission(contentEnvelope: unknown): Promise<void> {
  await database.exec('set session_replication_role = replica');
  try {
    await database.query(`
      insert into workshop_submissions (
        submission_id, package_record_id, package_id, work_item_id, draft_id,
        revision, snapshot_id, snapshot_hash, validation_run_id,
        ruleset_version, ruleset_manifest_hash, report_hash, content_envelope,
        content_hash, payload_bytes, version, submitted_by_profile_id
      ) values (
        $1, $2, $3, $4, $5, 0, $6, $7, $8,
        'review-queue-migration-v1', $7, $7, $9::jsonb,
        $7, 1, '1.2.3', $10
      )
    `, [
      ids.submission,
      ids.packageRecord,
      packageId,
      ids.workItem,
      ids.draft,
      ids.snapshot,
      hash,
      ids.validationRun,
      JSON.stringify(contentEnvelope),
      ids.profile,
    ]);
  } finally {
    await database.exec('set session_replication_role = origin');
  }
}

beforeEach(async () => {
  database = new PGlite();
  await applyMigration(migrations[0]!);
  await applyMigration(migrations[1]!);
});

afterEach(async () => {
  await database.close();
});

describe('Workshop review queue projection migration', () => {
  it('expands, backfills, validates, and contracts an immutable submission', async () => {
    await insertLegacySubmission(legacyContent);
    await applyMigration(reviewQueueMigrations[0]!);

    const expanded = await database.query<{
      index_exists: boolean;
      not_null: boolean;
      projection: unknown;
    }>(`
      select
        attribute.attnotnull not_null,
        submission.review_queue_summary_envelope projection,
        to_regclass('workshop_submissions_review_queue_keyset_idx') is not null
          as index_exists
      from workshop_submissions submission
      join pg_attribute attribute
        on attribute.attrelid = 'workshop_submissions'::regclass
        and attribute.attname = 'review_queue_summary_envelope'
      where submission.submission_id = $1
    `, [ids.submission]);
    expect(expanded.rows).toEqual([{
      index_exists: true,
      not_null: false,
      projection: null,
    }]);

    await applyMigration(reviewQueueMigrations[1]!);

    const projection = await database.query<{
      display_name: string;
      package_id: string;
      package_type: string;
      projection_bytes: number;
      schema_version: number;
      version: string;
    }>(`
      select
        (review_queue_summary_envelope ->> 'schemaVersion')::int schema_version,
        review_queue_summary_envelope #>> '{data,packageId}' package_id,
        review_queue_summary_envelope #>> '{data,packageType}' package_type,
        review_queue_summary_envelope #>> '{data,version}' version,
        review_queue_summary_envelope #>> '{data,displayName}' display_name,
        octet_length(review_queue_summary_envelope::text)::int projection_bytes
      from workshop_submissions
      where submission_id = $1
    `, [ids.submission]);
    expect(projection.rows).toMatchObject([{
      schema_version: 1,
      package_id: packageId,
      package_type: 'mod',
      version: '1.2.3',
      display_name: 'Snow',
    }]);
    expect(projection.rows[0]?.projection_bytes).toBeLessThanOrEqual(1_024);

    const index = await database.query<{ indexdef: string }>(`
      select indexdef
      from pg_indexes
      where indexname = 'workshop_submissions_review_queue_keyset_idx'
    `);
    expect(index.rows[0]?.indexdef).toMatch(
      /\(submitted_at DESC NULLS LAST, submission_id DESC NULLS LAST\)$/u,
    );

    const triggerAfterBackfill = await database.query<{ enabled: string }>(`
      select tgenabled enabled
      from pg_trigger
      where tgrelid = 'workshop_submissions'::regclass
        and tgname = 'workshop_submissions_guard'
    `);
    expect(triggerAfterBackfill.rows).toEqual([{ enabled: 'O' }]);

    await applyMigration(reviewQueueMigrations[2]!);
    const validated = await database.query<{
      not_null: boolean;
      validated: boolean;
    }>(`
      select attribute.attnotnull not_null, constraint_record.convalidated validated
      from pg_attribute attribute
      join pg_constraint constraint_record
        on constraint_record.conrelid = attribute.attrelid
        and constraint_record.conname =
          'workshop_submissions_review_queue_summary'
      where attribute.attrelid = 'workshop_submissions'::regclass
        and attribute.attname = 'review_queue_summary_envelope'
    `);
    expect(validated.rows).toEqual([{ not_null: false, validated: true }]);

    await applyMigration(reviewQueueMigrations[3]!);
    const integrity = await database.query<{
      function_definition: string;
      not_null: boolean;
      trigger_enabled: string;
    }>(`
      select
        pg_get_functiondef(
          'public.workshop_guard_submission()'::regprocedure
        ) function_definition,
        attribute.attnotnull not_null,
        trigger.tgenabled trigger_enabled
      from pg_trigger trigger
      join pg_attribute attribute
        on attribute.attrelid = trigger.tgrelid
        and attribute.attname = 'review_queue_summary_envelope'
      where trigger.tgrelid = 'public.workshop_submissions'::regclass
        and trigger.tgname = 'workshop_submissions_guard'
    `);
    expect(integrity.rows[0]?.function_definition).toContain(
      'NEW.review_queue_summary_envelope',
    );
    expect(integrity.rows[0]?.not_null).toBe(true);
    expect(integrity.rows[0]?.trigger_enabled).toBe('O');
  });

  it('rolls back an unsupported backfill and restores the immutable trigger', async () => {
    await insertLegacySubmission({
      ...legacyContent,
      schemaVersion: 2,
    });
    await applyMigration(reviewQueueMigrations[0]!);

    await expect(applyMigration(reviewQueueMigrations[1]!)).rejects.toThrow(
      'unsupported submission envelope',
    );
    const state = await database.query<{
      enabled: string;
      projection: unknown;
    }>(`
      select trigger.tgenabled enabled,
        submission.review_queue_summary_envelope projection
      from workshop_submissions submission
      join pg_trigger trigger
        on trigger.tgrelid = 'workshop_submissions'::regclass
        and trigger.tgname = 'workshop_submissions_guard'
      where submission.submission_id = $1
    `, [ids.submission]);
    expect(state.rows).toEqual([{ enabled: 'O', projection: null }]);
  });
});
