import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } from '@daoyuan/domain/dymod/media-types';
import { publicationFailureDataSchemaV1 } from '@daoyuan/publication/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  createWorkshopPGliteTestDatabase,
  withReplicaFixtureWrites,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import {
  completeCleanupItemRowsRead,
  inRowCountedTransaction,
  type ReturnedRowsEntry,
} from '@daoyuan/database/testing/workshop/query-log';

import { createDrizzleWorkshopPublicationCleanupPersistence } from './drizzle-cleanup-persistence';

const cleanupBatchId = '01890d57-02d8-7cc1-98a1-000000000001';
const sourcePackageRecordId = '01890d57-02d8-7cc1-98a1-000000000002';
const sourceReleasePublicationId = '01890d57-02d8-7cc1-98a1-000000000003';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const publicOrigin = 'https://workshop-preview.public.blob.example.test';
const privateOrigin = 'https://workshop-preview.private.blob.example.test';
const pageSize = 4;
const baseTime = Date.parse('2030-01-01T00:00:00.000Z');

const retryableItemFailure = publicationFailureDataSchemaV1.parse({
  code: 'PUBLICATION_CLEANUP_PROVIDER_UNAVAILABLE',
  classification: 'cleanup',
  retryable: true,
  safeMessage: 'Publication cleanup provider was temporarily unavailable',
});
const terminalItemFailure = publicationFailureDataSchemaV1.parse({
  code: 'PUBLICATION_CLEANUP_PROVIDER_REJECTED',
  classification: 'cleanup',
  retryable: false,
  safeMessage: 'Publication cleanup provider rejected the deletion',
});

let testDatabase: WorkshopPGliteTestDatabase;
const persistence = createDrizzleWorkshopPublicationCleanupPersistence();

function at(offsetMs: number): string {
  return new Date(baseTime + offsetMs).toISOString();
}

function minutes(value: number): number {
  return value * 60 * 1_000;
}

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
  statements?: ReturnedRowsEntry[],
): Promise<Result> {
  return statements
    ? inRowCountedTransaction(testDatabase.database, statements, operation)
    : testDatabase.execute((database) => database.transaction(operation));
}

/**
 * Seeds the mixed-Store handoff of a failed first publication: written image
 * objects in ordinal order followed by its private artifact.
 */
async function seedCleanupBatch(itemCount: number): Promise<void> {
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      insert into workshop_blob_cleanup_batches (
        cleanup_batch_id, source_package_record_id, environment, store,
        store_identity, status, source_publication_count, item_count,
        requested_at, updated_at
      ) values (
        $1, $2, 'preview', 'mixed', 'workshop-publication-mixed-v1', 'pending',
        1, $3, $4, $4
      )
    `, [cleanupBatchId, sourcePackageRecordId, itemCount, at(-minutes(60))]);
    await testDatabase.database.query(`
      insert into workshop_blob_cleanup_sources (
        cleanup_batch_id, source_release_publication_id
      ) values ($1, $2)
    `, [cleanupBatchId, sourceReleasePublicationId]);
    await testDatabase.database.query(`
      with fixture as (
        select ordinal, ordinal = $5::integer - 1 is_artifact,
          '01890d57-02d8-7cc1-98a1-' || lpad(to_hex(4096 + ordinal), 12, '0') item_id,
          '01890d57-02d8-7cc1-98a1-' || lpad(to_hex(8192 + ordinal), 12, '0') object_id,
          '01890d57-02d8-7cc1-98a1-' || lpad(to_hex(12288 + ordinal), 12, '0') asset_id,
          encode(sha256(convert_to('cleanup-object-' || ordinal, 'UTF8')), 'hex') sha256
        from generate_series(0, $5::integer - 1) ordinal
      ), located as (
        select fixture.*,
          'packages/' || $2::text || '/releases/1.0.0/' || case when is_artifact
            then 'artifact.dymod' else 'assets/' || sha256 || '.webp' end pathname
        from fixture
      )
      insert into workshop_blob_cleanup_items (
        cleanup_item_id, cleanup_batch_id, source_release_publication_id,
        source_object_id, source_object_status, ordinal, build_plan_hash,
        object_inventory_hash, owner_package_record_id, owner_package_id,
        owner_version, kind, asset_id, environment, store, store_identity,
        public_origin, pathname, url, download_url, etag, blob_id, sha256,
        byte_length, normalizer_version, mime_type, content_type, width, height,
        status, created_at, updated_at
      )
      select item_id::uuid, $1::uuid, $3::uuid, object_id::uuid, 'verified', ordinal,
        repeat('b', 64), repeat('c', 64), $2::uuid, $4, '1.0.0',
        case when is_artifact then 'artifact' else 'asset' end
          ::workshop_blob_cleanup_object_kind,
        case when is_artifact then null else asset_id::uuid end, 'preview',
        case when is_artifact then 'private' else 'public' end,
        case when is_artifact then 'workshop-preview-blob-private'
          else 'workshop-preview-blob-public' end,
        $6::text, pathname,
        case when is_artifact then $7::text else $6::text end || '/' || pathname,
        case when is_artifact then null else $6::text || '/' || pathname || '?download=1' end,
        'etag-' || ordinal,
        case when is_artifact then null else 'sha256:' || sha256 end,
        sha256, 4096 + ordinal,
        case when is_artifact then null else 'static-lossless-webp-v3' end,
        case when is_artifact then 'application/octet-stream' else 'image/webp' end,
        case when is_artifact then 'application/octet-stream' else 'image/webp' end,
        case when is_artifact then null else 16 end,
        case when is_artifact then null else 9 end,
        'pending', $8::timestamptz, $8::timestamptz
      from located
    `, [
      cleanupBatchId,
      sourcePackageRecordId,
      sourceReleasePublicationId,
      `mod:${publisherId}.snow`,
      itemCount,
      publicOrigin,
      privateOrigin,
      at(-minutes(60)),
    ]);
  });
}

async function readBatchCounters() {
  const result = await testDatabase.database.query<{
    status: string;
    deleted_item_count: number;
    deleted_items: number;
  }>(`
    select batch.status, batch.deleted_item_count,
      (select count(*)::int from workshop_blob_cleanup_items item
        where item.cleanup_batch_id = batch.cleanup_batch_id
          and item.status = 'deleted') deleted_items
    from workshop_blob_cleanup_batches batch
    where batch.cleanup_batch_id = $1
  `, [cleanupBatchId]);
  return result.rows[0];
}

const now = new Date(baseTime);

function readWork(statements?: ReturnedRowsEntry[]) {
  return inTransaction(transaction => persistence.readBatch(transaction, {
    cleanupBatchId,
    environment: 'preview',
    maxItems: pageSize,
    maxWorkflowRuns: 4,
    now,
  }), statements);
}

describe('Publication cleanup persistence', () => {
  beforeEach(async () => {
    testDatabase = await createWorkshopPGliteTestDatabase();
  });

  afterEach(async () => {
    await testDatabase?.close();
  });

  it('pages the pending inventory and counts duplicate deletion acknowledgements only once', async () => {
    await seedCleanupBatch(6);
    const statements: ReturnedRowsEntry[] = [];
    const first = await readWork(statements);
    if (first.kind !== 'cleanup') throw new Error('Expected pending work');
    expect(first.items.map(({ ordinal }) => ordinal)).toEqual([0, 1, 2, 3]);
    expect(first.hasMoreItems).toBe(true);
    expect(completeCleanupItemRowsRead(statements)).toBe(4);
    await expect(readWork()).resolves.toEqual(first);
    const firstItem = first.items[0]!;
    const record = (cleanupItemId: string) => inTransaction(transaction => persistence.recordItemDeleted(
      transaction, { cleanupBatchId, cleanupItemId, now },
    ));
    await record(firstItem.cleanupItemId);
    await record(firstItem.cleanupItemId);
    await expect(readBatchCounters()).resolves.toEqual({
      status: 'pending', deleted_item_count: 1, deleted_items: 1,
    });
    for (const item of first.items.slice(1)) await record(item.cleanupItemId);
    const second = await readWork();
    if (second.kind !== 'cleanup') throw new Error('Expected remaining pending work');
    expect(second.items.map(({ ordinal }) => ordinal)).toEqual([4, 5]);
    expect(second.hasMoreItems).toBe(false);
    for (const item of second.items) await record(item.cleanupItemId);
    await expect(inTransaction(transaction => persistence.completeBatch(transaction, {
      cleanupBatchId, now,
    }))).resolves.toBe('completed');
    await expect(readWork()).resolves.toEqual({ kind: 'completed' });
  });

  it('leaves transient failures immediately eligible and rejects stale failure evidence after deletion', async () => {
    await seedCleanupBatch(1);
    const work = await readWork();
    if (work.kind !== 'cleanup') throw new Error('Expected pending work');
    const cleanupItemId = work.items[0]!.cleanupItemId;
    const input = { cleanupBatchId, cleanupItemId, now };
    const fail = (failure: typeof retryableItemFailure) => inTransaction(transaction => (
      persistence.recordBatchFailure(transaction, { ...input, failure })
    ));
    await expect(fail(retryableItemFailure)).resolves.toBe(true);
    await expect(readWork()).resolves.toEqual(work);
    await inTransaction(transaction => persistence.recordItemDeleted(transaction, input));
    await expect(fail(terminalItemFailure)).resolves.toBe(false);
    await expect(inTransaction(transaction => persistence.completeBatch(transaction, {
      cleanupBatchId, now,
    }))).resolves.toBe('completed');
  });

  it('returns the first committed destination when a duplicate delivery tries to freeze another', async () => {
    await seedCleanupBatch(1);
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      update workshop_blob_cleanup_items
      set source_object_status = 'planned', url = null, etag = null, content_type = null
      where cleanup_batch_id = $1
    `, [cleanupBatchId]));
    const work = await readWork();
    if (work.kind !== 'cleanup') throw new Error('Expected pending work');
    const item = work.items[0]!;
    const destination = {
      store: 'private',
      url: `${privateOrigin}/${item.pathname}`,
      contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      etag: 'first-object-etag',
    } as const;
    const freeze = (etag: string) => inTransaction(transaction => persistence.freezeItemDestination(
      transaction, { cleanupBatchId, cleanupItemId: item.cleanupItemId, now, destination: { ...destination, etag } },
    ));

    await expect(freeze(destination.etag)).resolves.toEqual(destination);
    await expect(freeze('later-object-etag')).resolves.toEqual(destination);
    await expect(readWork()).resolves.toMatchObject({ items: [{ destination }] });
  });

  it('never reads deletion work until every recorded Workflow ID is resolved', async () => {
    await seedCleanupBatch(1);
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      update workshop_blob_cleanup_batches
      set status = 'waiting_for_workflows', pending_workflow_run_ids = array['first', 'second']
      where cleanup_batch_id = $1
    `, [cleanupBatchId]));
    await expect(readWork()).resolves.toEqual({ kind: 'waiting', workflowRunIds: ['first', 'second'] });
    const forget = (workflowRunIds: string[]) => inTransaction(transaction => (
      persistence.forgetTerminalWorkflowRuns(transaction, { cleanupBatchId, now, workflowRunIds })
    ));
    await forget(['first']);
    await forget(['first']);
    await expect(readWork()).resolves.toEqual({ kind: 'waiting', workflowRunIds: ['second'] });
    await forget(['second']);
    await expect(readWork()).resolves.toMatchObject({ kind: 'cleanup' });
  });
});
