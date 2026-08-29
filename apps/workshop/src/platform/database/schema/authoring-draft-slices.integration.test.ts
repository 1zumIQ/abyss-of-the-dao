import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createBlankAuthoringDraft } from '@/modules/authoring/domain';
import {
  encodeAuthoringDraftSliceForStorage,
  encodeAuthoringDraftForStorage,
  materializeAuthoringDraftFromStorage,
} from '@/modules/content/server';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

const profileId = '019b1022-8a8e-7a86-96e8-3d458ac39001';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39002';
const workItemId = '019b1022-8a8e-7a86-96e8-3d458ac39003';
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac39004';
const publisherId = `pub_v1_${'a'.repeat(32)}`;

const baseDraft = createBlankAuthoringDraft('Snow');
const currentDraft = { ...baseDraft, summary: 'after' };
const base = encodeAuthoringDraftForStorage(baseDraft);
const current = encodeAuthoringDraftForStorage(currentDraft);
const basic = encodeAuthoringDraftSliceForStorage(
  { kind: 'basic', itemKey: '' },
  {
    present: true,
    value: {
      version: currentDraft.version,
      displayName: currentDraft.displayName,
      summary: currentDraft.summary,
      tags: currentDraft.tags,
    },
  },
);
const forgedReadme = encodeAuthoringDraftSliceForStorage(
  { kind: 'readme', itemKey: '' },
  { present: true, value: 'forged later transaction' },
);

let database: PGlite;
let testDatabase: WorkshopPGliteTestDatabase;

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
  await database.query(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name
    ) values ($1, $2, $3, 'snow', 'Snow')
  `, [profileId, `dsk_v1_${'b'.repeat(64)}`, publisherId]);
  await database.query(
    'insert into workshop_profile_usage (profile_id) values ($1)',
    [profileId],
  );
  await database.exec('begin');
  try {
    await database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id
      ) values ($1, 'mod', 'snow', $2, $3, $2)
    `, [packageRecordId, profileId, publisherId]);
    await database.query(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, creation_request_id,
        creation_command_hash, created_by_profile_id
      ) values ($1, $2, $1, $3, $4)
    `, [workItemId, packageRecordId, 'a'.repeat(64), profileId]);
    await database.query(`
      insert into workshop_authoring_drafts (
        draft_id, work_item_id, revision, content_envelope, content_hash,
        payload_bytes, base_content_hash, base_payload_bytes,
        created_by_profile_id, updated_by_profile_id
      ) values ($1, $2, 0, $3::jsonb, $4, $5, $4, $5, $6, $6)
    `, [
      draftId,
      workItemId,
      JSON.stringify(base.envelope),
      base.contentHash,
      base.payloadBytes,
      profileId,
    ]);
    await database.query(`
      insert into workshop_unpublished_quota_allocations (
        package_record_id, work_item_id, content_owner_profile_id, content_bytes
      ) values ($1, $2, $3, $4)
    `, [packageRecordId, workItemId, profileId, base.payloadBytes]);
    await database.exec('commit');
  } catch (error) {
    await database.exec('rollback').catch(() => undefined);
    throw error;
  }
});

afterEach(async () => {
  await testDatabase.close();
});

async function commitBasicRevision(): Promise<void> {
  await database.exec('begin');
  try {
    await database.query(`
      update workshop_authoring_drafts
      set revision = 1,
          content_hash = $2,
          payload_bytes = $3,
          updated_at = updated_at + interval '1 second'
      where draft_id = $1
    `, [draftId, current.contentHash, current.payloadBytes]);
    await database.query(`
      update workshop_unpublished_quota_allocations
      set content_bytes = $2
      where package_record_id = $1
    `, [packageRecordId, current.payloadBytes]);
    await database.query(`
      insert into workshop_authoring_draft_slices (
        draft_id, draft_revision, kind, item_key, value_envelope,
        value_hash, value_bytes, updated_at
      )
      select draft_id, revision, 'basic', '', $2::jsonb, $3, $4, updated_at
      from workshop_authoring_drafts
      where draft_id = $1
    `, [
      draftId,
      JSON.stringify(basic.envelope),
      basic.contentHash,
      basic.payloadBytes,
    ]);
    await database.exec('commit');
  } catch (error) {
    await database.exec('rollback').catch(() => undefined);
    throw error;
  }
}

async function expectDeferredCommitRejection(
  update: () => Promise<void>,
): Promise<void> {
  await database.exec('begin');
  try {
    await update();
    await expect(database.exec('commit')).rejects.toThrow(
      'must commit with a current-transaction slice',
    );
  } finally {
    await database.exec('rollback').catch(() => undefined);
  }
}

describe('Workshop Authoring Draft slice invariants', () => {
  it('initializes omitted base identity and rejects a mismatched explicit base', async () => {
    await database.exec('begin');
    try {
      await database.query(
        'delete from workshop_authoring_drafts where draft_id = $1',
        [draftId],
      );
      await database.query(`
        insert into workshop_authoring_drafts (
          draft_id, work_item_id, revision, content_envelope, content_hash,
          payload_bytes, created_by_profile_id, updated_by_profile_id
        ) values ($1, $2, 0, $3::jsonb, $4, $5, $6, $6)
      `, [
        draftId,
        workItemId,
        JSON.stringify(base.envelope),
        base.contentHash,
        base.payloadBytes,
        profileId,
      ]);
      await database.exec('commit');
    } catch (error) {
      await database.exec('rollback').catch(() => undefined);
      throw error;
    }
    const initialized = await database.query<{
      base_content_hash: string;
      base_payload_bytes: number;
    }>(`
      select base_content_hash, base_payload_bytes::int
      from workshop_authoring_drafts
      where draft_id = $1
    `, [draftId]);
    expect(initialized.rows).toEqual([{
      base_content_hash: base.contentHash,
      base_payload_bytes: base.payloadBytes,
    }]);

    await database.exec('begin');
    try {
      await database.query(
        'delete from workshop_authoring_drafts where draft_id = $1',
        [draftId],
      );
      await expect(database.query(`
        insert into workshop_authoring_drafts (
          draft_id, work_item_id, revision, content_envelope, content_hash,
          payload_bytes, base_content_hash, base_payload_bytes,
          created_by_profile_id, updated_by_profile_id
        ) values ($1, $2, 0, $3::jsonb, $4, $5, $6, $7, $8, $8)
      `, [
        draftId,
        workItemId,
        JSON.stringify(base.envelope),
        base.contentHash,
        base.payloadBytes,
        'f'.repeat(64),
        base.payloadBytes + 1,
        profileId,
      ])).rejects.toThrow('base identity must equal its initial content identity');
    } finally {
      await database.exec('rollback').catch(() => undefined);
    }
  });

  it('keeps the base immutable and rejects a parent CAS without a slice', async () => {
    await expect(database.query(`
      update workshop_authoring_drafts
      set content_envelope = $2::jsonb
      where draft_id = $1
    `, [draftId, JSON.stringify(current.envelope)])).rejects.toThrow(
      'Workshop draft base storage is immutable',
    );
    await expect(database.query(`
      update workshop_authoring_drafts
      set base_content_hash = $2
      where draft_id = $1
    `, [draftId, 'f'.repeat(64)])).rejects.toThrow(
      'Workshop draft base storage is immutable',
    );

    await expectDeferredCommitRejection(async () => {
      await database.query(`
        update workshop_authoring_drafts
        set revision = 1,
            content_hash = $2,
            payload_bytes = $3,
            updated_at = updated_at + interval '1 second'
        where draft_id = $1
      `, [draftId, current.contentHash, current.payloadBytes]);
      await database.query(`
        update workshop_unpublished_quota_allocations
        set content_bytes = $2
        where package_record_id = $1
      `, [packageRecordId, current.payloadBytes]);
    });
  });

  it('requires every slice write to share its parent CAS transaction', async () => {
    await commitBasicRevision();
    await expect(database.query(`
      insert into workshop_authoring_draft_slices (
        draft_id, draft_revision, kind, item_key, value_envelope,
        value_hash, value_bytes, updated_at
      )
      select draft_id, revision, 'readme', '', $2::jsonb, $3, $4, updated_at
      from workshop_authoring_drafts
      where draft_id = $1
    `, [
      draftId,
      JSON.stringify(forgedReadme.envelope),
      forgedReadme.contentHash,
      forgedReadme.payloadBytes,
    ])).rejects.toThrow('require a parent CAS in the current transaction');
  });

  it('materializes a valid revision while rejecting rewrite, delete, and frozen writes', async () => {
    await commitBasicRevision();
    const row = await database.query<{
      base_content_hash: string;
      base_payload_bytes: number;
      content_envelope: unknown;
      content_hash: string;
      draft_id: string;
      payload_bytes: number;
      revision: number;
    }>(`
      select draft_id, revision::int, content_envelope, content_hash,
        payload_bytes::int, base_content_hash, base_payload_bytes::int
      from workshop_authoring_drafts
      where draft_id = $1
    `, [draftId]);
    const slices = await database.query<{
      draft_revision: number;
      item_key: string;
      kind: 'basic';
      value_bytes: number;
      value_envelope: unknown;
      value_hash: string;
    }>(`
      select draft_revision::int, kind, item_key, value_envelope,
        value_hash, value_bytes::int
      from workshop_authoring_draft_slices
      where draft_id = $1
    `, [draftId]);
    expect(materializeAuthoringDraftFromStorage({
      draftId: row.rows[0]!.draft_id,
      revision: row.rows[0]!.revision,
      contentEnvelope: row.rows[0]!.content_envelope,
      contentHash: row.rows[0]!.content_hash,
      payloadBytes: row.rows[0]!.payload_bytes,
      baseContentHash: row.rows[0]!.base_content_hash,
      basePayloadBytes: row.rows[0]!.base_payload_bytes,
    }, slices.rows.map((slice) => ({
      draftRevision: slice.draft_revision,
      kind: slice.kind,
      itemKey: slice.item_key,
      valueEnvelope: slice.value_envelope,
      valueHash: slice.value_hash,
      valueBytes: slice.value_bytes,
    }))).data).toEqual(currentDraft);

    await expect(database.query(`
      update workshop_authoring_draft_slices
      set value_hash = $2
      where draft_id = $1 and kind = 'basic' and item_key = ''
    `, [draftId, 'f'.repeat(64)])).rejects.toThrow(
      'require a parent CAS in the current transaction',
    );
    await expect(database.query(`
      delete from workshop_authoring_draft_slices
      where draft_id = $1 and kind = 'basic' and item_key = ''
    `, [draftId])).rejects.toThrow('cannot be deleted directly');

    await database.query(
      'update workshop_authoring_drafts set frozen_at = now() where draft_id = $1',
      [draftId],
    );
    await expect(database.query(`
      insert into workshop_authoring_draft_slices (
        draft_id, draft_revision, kind, item_key, value_envelope,
        value_hash, value_bytes, updated_at
      )
      select draft_id, revision, 'readme', '', $2::jsonb, $3, $4, updated_at
      from workshop_authoring_drafts
      where draft_id = $1
    `, [
      draftId,
      JSON.stringify(forgedReadme.envelope),
      forgedReadme.contentHash,
      forgedReadme.payloadBytes,
    ])).rejects.toThrow('Frozen Workshop Draft slices are immutable');

    await database.query(
      'delete from workshop_packages where package_record_id = $1',
      [packageRecordId],
    );
    const cascaded = await database.query<{ count: number }>(`
      select count(*)::int
      from workshop_authoring_draft_slices
      where draft_id = $1
    `, [draftId]);
    expect(cascaded.rows).toEqual([{ count: 0 }]);
  });

  it('enforces address, envelope, and integrity field checks independently', async () => {
    await database.exec('set session_replication_role = replica');
    try {
      await expect(database.query(`
        insert into workshop_authoring_draft_slices (
          draft_id, draft_revision, kind, item_key, value_envelope,
          value_hash, value_bytes, updated_at
        )
        select draft_id, 1, 'basic', 'unexpected', $2::jsonb, $3, 1, updated_at
        from workshop_authoring_drafts
        where draft_id = $1
      `, [
        draftId,
        JSON.stringify(basic.envelope),
        basic.contentHash,
      ])).rejects.toThrow('workshop_authoring_draft_slices_address');
      await expect(database.query(`
        insert into workshop_authoring_draft_slices (
          draft_id, draft_revision, kind, item_key, value_envelope,
          value_hash, value_bytes, updated_at
        )
        select draft_id, 1, 'basic', '', '[]'::jsonb, $2, 1, updated_at
        from workshop_authoring_drafts
        where draft_id = $1
      `, [draftId, basic.contentHash])).rejects.toThrow(
        'workshop_authoring_draft_slices_value_envelope',
      );
      await expect(database.query(`
        insert into workshop_authoring_draft_slices (
          draft_id, draft_revision, kind, item_key, value_envelope,
          value_hash, value_bytes, updated_at
        )
        select draft_id, 1, 'basic', '', $2::jsonb, 'invalid', 1, updated_at
        from workshop_authoring_drafts
        where draft_id = $1
      `, [draftId, JSON.stringify(basic.envelope)])).rejects.toThrow(
        'workshop_authoring_draft_slices_value_hash_format',
      );
    } finally {
      await database.exec('set session_replication_role = origin');
    }
  });
});
