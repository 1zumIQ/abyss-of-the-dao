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
const imagePermitMigration = migrations.find(
  ({ folderMillis }) => folderMillis === 1_785_155_421_558,
);
const draftSliceMigrations = [
  1_785_155_564_341,
  1_785_155_565_341,
  1_785_155_566_341,
  1_785_155_567_341,
].map((folderMillis) =>
  migrations.find((migration) => migration.folderMillis === folderMillis));

if (
  imagePermitMigration === undefined
  || draftSliceMigrations.some((migration) => migration === undefined)
) {
  throw new Error('Image permit or Draft slice phase lineage is incomplete');
}

const ids = {
  profile: '019b1022-8a8e-7a86-96e8-3d458ac38001',
  legacyPackage: '019b1022-8a8e-7a86-96e8-3d458ac38101',
  legacyWorkItem: '019b1022-8a8e-7a86-96e8-3d458ac38201',
  legacyDraft: '019b1022-8a8e-7a86-96e8-3d458ac38301',
  oldWriterPackage: '019b1022-8a8e-7a86-96e8-3d458ac38102',
  oldWriterWorkItem: '019b1022-8a8e-7a86-96e8-3d458ac38202',
  oldWriterDraft: '019b1022-8a8e-7a86-96e8-3d458ac38302',
  omittedBasePackage: '019b1022-8a8e-7a86-96e8-3d458ac38103',
  omittedBaseWorkItem: '019b1022-8a8e-7a86-96e8-3d458ac38203',
  omittedBaseDraft: '019b1022-8a8e-7a86-96e8-3d458ac38303',
  forgedBasePackage: '019b1022-8a8e-7a86-96e8-3d458ac38104',
  forgedBaseWorkItem: '019b1022-8a8e-7a86-96e8-3d458ac38204',
  forgedBaseDraft: '019b1022-8a8e-7a86-96e8-3d458ac38304',
  uploadIntentRetry: '019b1022-8a8e-7a86-96e8-3d458ac38401',
  uploadIntentReserved: '019b1022-8a8e-7a86-96e8-3d458ac38402',
  uploadIntentAttached: '019b1022-8a8e-7a86-96e8-3d458ac38403',
} as const;
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const hash = 'a'.repeat(64);
const baseEnvelope = {
  schemaVersion: 1,
  data: {
    version: '1.0.0',
    displayName: 'Migration Draft',
    summary: 'before',
    dependencies: {},
    conflicts: {},
    entries: {},
    ordering: {
      worldbookOrder: [],
      regexOrder: [],
      styleOrder: [],
    },
    readme: null,
    styles: {},
    assets: {},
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

async function inSqlTransaction(sql: string): Promise<void> {
  await database.exec('begin');
  try {
    await database.exec(sql);
    await database.exec('commit');
  } catch (error) {
    await database.exec('rollback');
    throw error;
  }
}

async function installDraftParents(): Promise<void> {
  await database.query(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name, public_display_name
    ) values ($1, $2, $3, 'migration_owner', 'Migration Owner', 'Migration Owner')
  `, [ids.profile, `dsk_v1_${'b'.repeat(64)}`, publisherId]);
  await database.query(`
    insert into workshop_packages (
      package_record_id, type, slug, owner_profile_id, publisher_id,
      created_by_profile_id
    ) values
      ($1, 'mod', 'legacy_draft', $5, $6, $5),
      ($2, 'mod', 'old_writer_draft', $5, $6, $5),
      ($3, 'mod', 'omitted_base_draft', $5, $6, $5),
      ($4, 'mod', 'forged_base_draft', $5, $6, $5)
  `, [
    ids.legacyPackage,
    ids.oldWriterPackage,
    ids.omittedBasePackage,
    ids.forgedBasePackage,
    ids.profile,
    publisherId,
  ]);
  await database.query(`
    insert into workshop_package_version_workflows (
      work_item_id, package_record_id, created_by_profile_id
    ) values
      ($1, $5, $9),
      ($2, $6, $9),
      ($3, $7, $9),
      ($4, $8, $9)
  `, [
    ids.legacyWorkItem,
    ids.oldWriterWorkItem,
    ids.omittedBaseWorkItem,
    ids.forgedBaseWorkItem,
    ids.legacyPackage,
    ids.oldWriterPackage,
    ids.omittedBasePackage,
    ids.forgedBasePackage,
    ids.profile,
  ]);
}

async function insertDraftWithoutBase(
  draftId: string,
  workItemId: string,
): Promise<void> {
  await database.query(`
    insert into workshop_authoring_drafts (
      draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
      created_by_profile_id, updated_by_profile_id
    ) values ($1, $2, $3::jsonb, $4, 256, $5, $5)
  `, [
    draftId,
    workItemId,
    JSON.stringify(baseEnvelope),
    hash,
    ids.profile,
  ]);
}

beforeEach(async () => {
  database = new PGlite();
  for (const migration of migrations.slice(0, 10)) {
    await applyMigration(migration);
  }
});

afterEach(async () => {
  await database.close();
});

describe('Workshop image permit and Draft slice migrations', () => {
  it('adds image normalization permits without mixing in Draft storage changes', async () => {
    await applyMigration(imagePermitMigration);

    const state = await database.query<{
      base_column_count: number;
      constraint_count: number;
      invalid_constraint_count: number;
      permit_table_exists: boolean;
      slice_table_exists: boolean;
      expiry_index_exists: boolean;
    }>(`
      select
        to_regclass('workshop_image_normalization_permits') is not null
          permit_table_exists,
        to_regclass('workshop_image_normalization_permits_expiry_idx') is not null
          expiry_index_exists,
        to_regclass('workshop_authoring_draft_slices') is not null
          slice_table_exists,
        (
          select count(*)::int
          from pg_attribute
          where attrelid = 'workshop_authoring_drafts'::regclass
            and attname in ('base_content_hash', 'base_payload_bytes')
        ) base_column_count,
        (
          select count(*)::int
          from pg_constraint
          where conrelid = 'workshop_image_normalization_permits'::regclass
            and contype <> 'n'
        ) constraint_count,
        (
          select count(*)::int
          from pg_constraint
          where conrelid = 'workshop_image_normalization_permits'::regclass
            and contype <> 'n'
            and not convalidated
        ) invalid_constraint_count
    `);
    expect(state.rows).toEqual([{
      base_column_count: 0,
      constraint_count: 10,
      invalid_constraint_count: 0,
      permit_table_exists: true,
      slice_table_exists: false,
      expiry_index_exists: true,
    }]);
  });

  it('allows only the processing retry transition added by the image permit phase',
    async () => {
      await applyMigration(imagePermitMigration);
      await installDraftParents();
      await insertDraftWithoutBase(ids.legacyDraft, ids.legacyWorkItem);

      await database.query(`
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id,
          package_record_id, draft_id, environment, state,
          quarantine_pathname, declared_byte_length, reserved_bytes,
          uploaded_byte_length, uploaded_content_type, uploaded_etag, uploaded_at,
          private_object_id, lease_id, lease_acquired_at, lease_expires_at,
          attempt_count, upload_token_expires_at, expires_at,
          raw_reconcile_until_at, created_at, updated_at
        )
        select
          intent_id, client_request_id, $1, $2, $3, 'preview', 'processing',
          'quarantine/' || intent_id::text || '/source',
          1024, 1024 + 8388608,
          1024, 'image/png', 'migration-etag', statement_timestamp(),
          private_object_id, lease_id,
          statement_timestamp(), statement_timestamp() + interval '5 minutes',
          1, statement_timestamp() + interval '5 minutes',
          statement_timestamp() + interval '6 hours',
          statement_timestamp() + interval '6 hours',
          statement_timestamp(), statement_timestamp()
        from (
          values
            ($4::uuid, $7::uuid, $10::uuid, $13::uuid),
            ($5::uuid, $8::uuid, $11::uuid, $14::uuid),
            ($6::uuid, $9::uuid, $12::uuid, $15::uuid)
        ) input(intent_id, client_request_id, private_object_id, lease_id)
      `, [
        ids.profile,
        ids.legacyPackage,
        ids.legacyDraft,
        ids.uploadIntentRetry,
        ids.uploadIntentReserved,
        ids.uploadIntentAttached,
        '019b1022-8a8e-7a86-96e8-3d458ac38501',
        '019b1022-8a8e-7a86-96e8-3d458ac38502',
        '019b1022-8a8e-7a86-96e8-3d458ac38503',
        '019b1022-8a8e-7a86-96e8-3d458ac38601',
        '019b1022-8a8e-7a86-96e8-3d458ac38602',
        '019b1022-8a8e-7a86-96e8-3d458ac38603',
        '019b1022-8a8e-7a86-96e8-3d458ac38701',
        '019b1022-8a8e-7a86-96e8-3d458ac38702',
        '019b1022-8a8e-7a86-96e8-3d458ac38703',
      ]);

      await expect(database.query(`
        update workshop_image_upload_intents
        set state = 'uploaded',
          lease_id = null,
          lease_acquired_at = null,
          lease_expires_at = null,
          updated_at = statement_timestamp()
        where upload_intent_id = $1
      `, [ids.uploadIntentRetry])).resolves.toBeDefined();
      await expect(database.query(`
        update workshop_image_upload_intents
        set state = 'reserved', updated_at = statement_timestamp()
        where upload_intent_id = $1
      `, [ids.uploadIntentReserved])).rejects.toMatchObject({ code: '23514' });
      await expect(database.query(`
        update workshop_image_upload_intents
        set state = 'attached', updated_at = statement_timestamp()
        where upload_intent_id = $1
      `, [ids.uploadIntentAttached])).rejects.toMatchObject({ code: '23514' });

      const retried = await database.query<{
        lease_id: string | null;
        state: string;
      }>(`
        select state, lease_id::text
        from workshop_image_upload_intents
        where upload_intent_id = $1
      `, [ids.uploadIntentRetry]);
      expect(retried.rows).toEqual([{ lease_id: null, state: 'uploaded' }]);
    });

  it('phases Draft storage into same-transaction slice invariants', async () => {
    await applyMigration(imagePermitMigration);
    await installDraftParents();
    await insertDraftWithoutBase(ids.legacyDraft, ids.legacyWorkItem);

    await applyMigration(draftSliceMigrations[0]!);
    await insertDraftWithoutBase(ids.oldWriterDraft, ids.oldWriterWorkItem);

    const expanded = await database.query<{
      base_content_hash: string | null;
      base_payload_bytes: number | null;
      base_columns_not_null: number;
      base_constraint_count: number;
      initializer_enabled: string;
      slice_table_exists: boolean;
    }>(`
      select
        draft.base_content_hash,
        draft.base_payload_bytes::int,
        to_regclass('workshop_authoring_draft_slices') is not null
          slice_table_exists,
        (
          select count(*)::int
          from pg_attribute
          where attrelid = 'workshop_authoring_drafts'::regclass
            and attname in ('base_content_hash', 'base_payload_bytes')
            and attnotnull
        ) base_columns_not_null,
        (
          select count(*)::int
          from pg_constraint
          where conrelid = 'workshop_authoring_drafts'::regclass
            and conname like 'workshop_authoring_drafts_base_%'
        ) base_constraint_count,
        (
          select tgenabled
          from pg_trigger
          where tgrelid = 'workshop_authoring_drafts'::regclass
            and tgname = 'workshop_authoring_drafts_initialize_base_storage'
        ) initializer_enabled
      from workshop_authoring_drafts draft
      where draft.draft_id = $1
    `, [ids.oldWriterDraft]);
    expect(expanded.rows).toEqual([{
      base_content_hash: hash,
      base_payload_bytes: 256,
      base_columns_not_null: 0,
      base_constraint_count: 0,
      initializer_enabled: 'O',
      slice_table_exists: true,
    }]);

    await applyMigration(draftSliceMigrations[1]!);
    const backfilled = await database.query<{
      base_content_hash: string;
      base_payload_bytes: number;
      draft_id: string;
    }>(`
      select draft_id::text, base_content_hash, base_payload_bytes::int
      from workshop_authoring_drafts
      order by draft_id
    `);
    expect(backfilled.rows).toEqual([
      {
        base_content_hash: hash,
        base_payload_bytes: 256,
        draft_id: ids.legacyDraft,
      },
      {
        base_content_hash: hash,
        base_payload_bytes: 256,
        draft_id: ids.oldWriterDraft,
      },
    ]);

    await applyMigration(draftSliceMigrations[2]!);
    const validated = await database.query<{
      conname: string;
      validated: boolean;
    }>(`
      select conname, convalidated validated
      from pg_constraint
      where conrelid = 'workshop_authoring_drafts'::regclass
        and conname in (
          'workshop_authoring_drafts_base_content_hash_format',
          'workshop_authoring_drafts_base_payload_bytes_nonnegative'
        )
      order by conname
    `);
    expect(validated.rows).toEqual([
      {
        conname: 'workshop_authoring_drafts_base_content_hash_format',
        validated: true,
      },
      {
        conname: 'workshop_authoring_drafts_base_payload_bytes_nonnegative',
        validated: true,
      },
    ]);

    await applyMigration(draftSliceMigrations[3]!);
    const contract = await database.query<{
      base_columns_not_null: number;
      current_slice_deferrable: boolean;
      current_slice_initially_deferred: boolean;
      initializer_definition: string;
      slice_guard_definition: string;
      snapshot_definition: string;
    }>(`
      select
        (
          select count(*)::int
          from pg_attribute
          where attrelid = 'workshop_authoring_drafts'::regclass
            and attname in ('base_content_hash', 'base_payload_bytes')
            and attnotnull
        ) base_columns_not_null,
        trigger.tgdeferrable current_slice_deferrable,
        trigger.tginitdeferred current_slice_initially_deferred,
        pg_get_functiondef(
          'public.workshop_initialize_draft_base_storage()'::regprocedure
        ) initializer_definition,
        pg_get_functiondef(
          'public.workshop_guard_authoring_draft_slice()'::regprocedure
        ) slice_guard_definition,
        pg_get_functiondef(
          'public.workshop_validate_snapshot_insert()'::regprocedure
        ) snapshot_definition
      from pg_trigger trigger
      where trigger.tgrelid = 'workshop_authoring_drafts'::regclass
        and trigger.tgname =
          'workshop_authoring_drafts_current_revision_slice'
    `);
    expect(contract.rows[0]).toMatchObject({
      base_columns_not_null: 2,
      current_slice_deferrable: true,
      current_slice_initially_deferred: true,
    });
    expect(contract.rows[0]?.initializer_definition).toContain(
      'base identity must equal its initial content identity',
    );
    expect(contract.rows[0]?.slice_guard_definition).toContain(
      'draft.xmin = pg_current_xact_id()::xid',
    );
    expect(contract.rows[0]?.snapshot_definition).toContain(
      'workshop_authoring_draft_slices',
    );
    expect(contract.rows[0]?.snapshot_definition).toContain(
      "#- ARRAY['data', 'entries', slice_row.item_key]",
    );

    await insertDraftWithoutBase(
      ids.omittedBaseDraft,
      ids.omittedBaseWorkItem,
    );
    await expect(database.query(`
      insert into workshop_authoring_drafts (
        draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
        base_content_hash, base_payload_bytes,
        created_by_profile_id, updated_by_profile_id
      ) values ($1, $2, $3::jsonb, $4, 256, $5, 257, $6, $6)
    `, [
      ids.forgedBaseDraft,
      ids.forgedBaseWorkItem,
      JSON.stringify(baseEnvelope),
      hash,
      'b'.repeat(64),
      ids.profile,
    ])).rejects.toThrow(
      'base identity must equal its initial content identity',
    );

    await expect(inSqlTransaction(`
      update workshop_authoring_drafts
      set revision = 1,
        content_hash = '${'c'.repeat(64)}',
        payload_bytes = payload_bytes + 1,
        updated_at = updated_at + interval '1 second'
      where draft_id = '${ids.legacyDraft}'::uuid;
    `)).rejects.toThrow(
      'revision must commit with a current-transaction slice',
    );

    await expect(inSqlTransaction(`
      update workshop_authoring_drafts
      set revision = 1,
        content_hash = '${'d'.repeat(64)}',
        payload_bytes = payload_bytes + 1,
        updated_at = updated_at + interval '1 second'
      where draft_id = '${ids.legacyDraft}'::uuid;
      insert into workshop_authoring_draft_slices (
        draft_id, draft_revision, kind, item_key,
        value_envelope, value_hash, value_bytes, updated_at
      )
      select draft_id, revision, 'basic', '',
        '{"schemaVersion":1,"data":{"present":true,"value":{"version":"1.0.0","displayName":"Migration Draft","summary":"after"}}}'::jsonb,
        '${'e'.repeat(64)}', 128, updated_at
      from workshop_authoring_drafts
      where draft_id = '${ids.legacyDraft}'::uuid;
    `)).resolves.toBeUndefined();

    const xidFence = await database.query<{ same_transaction: boolean }>(`
      select draft.xmin = slice.xmin same_transaction
      from workshop_authoring_drafts draft
      join workshop_authoring_draft_slices slice
        on slice.draft_id = draft.draft_id
      where draft.draft_id = $1
    `, [ids.legacyDraft]);
    expect(xidFence.rows).toEqual([{ same_transaction: true }]);

    await expect(database.query(`
      insert into workshop_authoring_draft_slices (
        draft_id, draft_revision, kind, item_key,
        value_envelope, value_hash, value_bytes, updated_at
      )
      select draft_id, revision, 'relations', '',
        '{"schemaVersion":1,"data":{"present":true,"value":{"dependencies":{},"conflicts":{}}}}'::jsonb,
        $2, 96, updated_at
      from workshop_authoring_drafts
      where draft_id = $1
    `, [ids.legacyDraft, 'f'.repeat(64)])).rejects.toThrow(
      'parent CAS in the current transaction',
    );
    await expect(database.query(`
      delete from workshop_authoring_draft_slices where draft_id = $1
    `, [ids.legacyDraft])).rejects.toThrow(
      'slices use tombstones and cannot be deleted directly',
    );
    await expect(database.query(`
      delete from workshop_authoring_drafts where draft_id = $1
    `, [ids.legacyDraft])).resolves.toBeDefined();
  });
});
