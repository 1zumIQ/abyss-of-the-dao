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
const validationMigrations = [
  1_785_152_793_901,
  1_785_152_794_901,
  1_785_152_795_901,
  1_785_152_796_901,
].map((folderMillis) =>
  migrations.find((migration) => migration.folderMillis === folderMillis));

if (validationMigrations.some((migration) => migration === undefined)) {
  throw new Error('Validation execution phase lineage is incomplete');
}

const ids = {
  queued: '019b1022-8a8e-7a86-96e8-3d458ac37001',
  running: '019b1022-8a8e-7a86-96e8-3d458ac37002',
  current: '019b1022-8a8e-7a86-96e8-3d458ac37003',
  invalid: '019b1022-8a8e-7a86-96e8-3d458ac37004',
  queuedClaim: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  runningClaim: '019b1022-8a8e-7a86-96e8-3d458ac37102',
  currentClaim: '019b1022-8a8e-7a86-96e8-3d458ac37103',
  invalidClaim: '019b1022-8a8e-7a86-96e8-3d458ac37104',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac37201',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac37202',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac37203',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac37204',
  profile: '019b1022-8a8e-7a86-96e8-3d458ac37205',
} as const;
const hash = 'a'.repeat(64);
const createdAt = '2026-07-27T00:00:00.000Z';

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

async function withReplicaRole(action: () => Promise<void>): Promise<void> {
  await database.exec('set session_replication_role = replica');
  try {
    await action();
  } finally {
    await database.exec('set session_replication_role = origin');
  }
}

async function insertQueuedRun(id: string): Promise<void> {
  await database.query(`
    insert into workshop_validation_runs (
      validation_run_id, snapshot_id, package_record_id, work_item_id, draft_id,
      revision, snapshot_hash, ruleset_version, ruleset_manifest_hash,
      created_by_profile_id, created_at, updated_at
    ) values (
      $1, $2, $3, $4, $5, 0, $6, 'migration-v1', $6, $7, $8, $8
    )
  `, [
    id,
    ids.snapshot,
    ids.packageRecord,
    ids.workItem,
    ids.draft,
    hash,
    ids.profile,
    createdAt,
  ]);
}

async function insertRunningRun(input: Readonly<{
  attemptCount: number;
  claimToken: string;
  deadlineSeconds?: number;
  id: string;
  revision: number;
  workflowRunId?: string;
}>): Promise<void> {
  const expandedColumns = input.workflowRunId === undefined
    ? ''
    : ', workflow_run_id, deadline_at';
  const expandedValues = input.workflowRunId === undefined
    ? ''
    : `, $10, $8::timestamptz + interval '${input.deadlineSeconds ?? 120} seconds'`;
  await database.query(`
    insert into workshop_validation_runs (
      validation_run_id, snapshot_id, package_record_id, work_item_id, draft_id,
      revision, snapshot_hash, ruleset_version, ruleset_manifest_hash,
      status, claim_token, claim_generation, attempt_count,
      claim_acquired_at, claim_expires_at, created_by_profile_id,
      created_at, started_at, updated_at${expandedColumns}
    ) values (
      $1, $2, $3, $4, $5, ${input.revision}, $6, 'migration-v1', $6,
      'running', $7, ${input.attemptCount}, ${input.attemptCount},
      $8::timestamptz + interval '1 second',
      $8::timestamptz + interval '40 seconds', $9,
      $8, $8::timestamptz + interval '1 second',
      $8::timestamptz + interval '1 second'${expandedValues}
    )
  `, [
    input.id,
    ids.snapshot,
    ids.packageRecord,
    ids.workItem,
    ids.draft,
    hash,
    input.claimToken,
    createdAt,
    ids.profile,
    ...(input.workflowRunId === undefined ? [] : [input.workflowRunId]),
  ]);
}

beforeEach(async () => {
  database = new PGlite();
  for (const migration of migrations.slice(0, 6)) {
    await applyMigration(migration);
  }
});

afterEach(async () => {
  await database.close();
});

describe('Workshop validation execution phase migration', () => {
  it('preserves new-writer values while phasing legacy rows into the final contract', async () => {
    await withReplicaRole(async () => {
      await insertQueuedRun(ids.queued);
      await insertRunningRun({
        attemptCount: 1,
        claimToken: ids.runningClaim,
        id: ids.running,
        revision: 1,
      });
    });

    await applyMigration(validationMigrations[0]!);
    await withReplicaRole(async () => {
      await insertRunningRun({
        attemptCount: 1,
        claimToken: ids.currentClaim,
        deadlineSeconds: 120,
        id: ids.current,
        revision: 2,
        workflowRunId: 'validation:current-writer',
      });
    });

    const expanded = await database.query<{
      admission_table_exists: boolean;
      deadline_not_null: boolean;
      workflow_validated: boolean;
    }>(`
      select
        attribute.attnotnull deadline_not_null,
        to_regclass('workshop_validation_admission_windows') is not null
          as admission_table_exists,
        constraint_record.convalidated workflow_validated
      from pg_attribute attribute
      join pg_constraint constraint_record
        on constraint_record.conrelid = attribute.attrelid
        and constraint_record.conname =
          'workshop_validation_runs_workflow_run_id'
      where attribute.attrelid = 'workshop_validation_runs'::regclass
        and attribute.attname = 'deadline_at'
    `);
    expect(expanded.rows).toEqual([{
      admission_table_exists: true,
      deadline_not_null: false,
      workflow_validated: false,
    }]);

    await applyMigration(validationMigrations[1]!);
    const backfilled = await database.query<{
      deadline_seconds: number;
      validation_run_id: string;
      workflow_run_id: string | null;
    }>(`
      select validation_run_id::text,
        workflow_run_id,
        extract(epoch from (deadline_at - created_at))::int deadline_seconds
      from workshop_validation_runs
      order by validation_run_id
    `);
    expect(backfilled.rows).toEqual([
      {
        deadline_seconds: 180,
        validation_run_id: ids.queued,
        workflow_run_id: null,
      },
      {
        deadline_seconds: 180,
        validation_run_id: ids.running,
        workflow_run_id: `legacy:${ids.running}`,
      },
      {
        deadline_seconds: 120,
        validation_run_id: ids.current,
        workflow_run_id: 'validation:current-writer',
      },
    ]);
    const legacyTrigger = await database.query<{ enabled: string }>(`
      select tgenabled enabled
      from pg_trigger
      where tgrelid = 'workshop_validation_runs'::regclass
        and tgname = 'workshop_validation_runs_guard'
    `);
    expect(legacyTrigger.rows).toEqual([{ enabled: 'O' }]);

    await applyMigration(validationMigrations[2]!);
    const validated = await database.query<{
      conname: string;
      validated: boolean;
    }>(`
      select conname, convalidated validated
      from pg_constraint
      where conrelid = 'workshop_validation_runs'::regclass
        and conname in (
          'workshop_validation_runs_claim_shape',
          'workshop_validation_runs_claim_shape_v2',
          'workshop_validation_runs_deadline_present_v2',
          'workshop_validation_runs_timestamp_shape',
          'workshop_validation_runs_timestamp_shape_v2',
          'workshop_validation_runs_workflow_run_id'
        )
      order by conname
    `);
    expect(validated.rows).toHaveLength(6);
    expect(validated.rows.every(({ validated: value }) => value)).toBe(true);

    await applyMigration(validationMigrations[3]!);
    const contracted = await database.query<{
      deadline_not_null: boolean;
      guard_names: string[];
      constraint_names: string[];
    }>(`
      select
        attribute.attnotnull deadline_not_null,
        array(
          select tgname
          from pg_trigger
          where tgrelid = 'workshop_validation_runs'::regclass
            and not tgisinternal
          order by tgname
        ) guard_names,
        array(
          select conname
          from pg_constraint
          where conrelid = 'workshop_validation_runs'::regclass
            and conname like 'workshop_validation_runs_%shape%'
          order by conname
        ) constraint_names
      from pg_attribute attribute
      where attribute.attrelid = 'workshop_validation_runs'::regclass
        and attribute.attname = 'deadline_at'
    `);
    expect(contracted.rows).toEqual([{
      deadline_not_null: true,
      guard_names: [
        'workshop_validation_runs_evidence_insert_guard',
        'workshop_validation_runs_evidence_update_guard',
        'workshop_validation_runs_execution_guard',
      ],
      constraint_names: [
        'workshop_validation_runs_claim_shape',
        'workshop_validation_runs_result_shape',
        'workshop_validation_runs_timestamp_shape',
      ],
    }]);
  });

  it('fails validation without clamping unsupported retry history', async () => {
    await applyMigration(validationMigrations[0]!);
    await withReplicaRole(async () => {
      await insertRunningRun({
        attemptCount: 4,
        claimToken: ids.invalidClaim,
        deadlineSeconds: 120,
        id: ids.invalid,
        revision: 3,
        workflowRunId: 'validation:legacy-over-limit',
      });
    });
    await applyMigration(validationMigrations[1]!);

    await expect(applyMigration(validationMigrations[2]!)).rejects.toThrow(
      'history exceeds the supported retry limit',
    );
    const state = await database.query<{
      deadline_not_null: boolean;
      retry_count: number;
      v2_constraint_count: number;
    }>(`
      select
        attribute.attnotnull deadline_not_null,
        run.attempt_count retry_count,
        (
          select count(*)::int
          from pg_constraint
          where conrelid = 'workshop_validation_runs'::regclass
            and conname like '%_v2'
        ) v2_constraint_count
      from workshop_validation_runs run
      join pg_attribute attribute
        on attribute.attrelid = 'workshop_validation_runs'::regclass
        and attribute.attname = 'deadline_at'
      where run.validation_run_id = $1
    `, [ids.invalid]);
    expect(state.rows).toEqual([{
      deadline_not_null: false,
      retry_count: 4,
      v2_constraint_count: 0,
    }]);
  });
});
