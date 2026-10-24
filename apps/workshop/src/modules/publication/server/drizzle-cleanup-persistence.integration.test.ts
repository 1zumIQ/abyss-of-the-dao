import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { publicationFailureDataSchemaV1 } from '@/modules/publication/domain';
import type { WorkshopDatabase, WorkshopDatabaseTransaction } from '@/platform/database/server';
import * as databaseSchema from '@/platform/database/schema';
import {
  createWorkshopPGliteTestDatabase,
  withReplicaFixtureWrites,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

import {
  PUBLICATION_CLEANUP_INCOMPLETE_FAILURE,
  type PublicationCleanupClaim,
} from './cleanup-service';
import { createDrizzleWorkshopPublicationCleanupPersistence } from './drizzle-cleanup-persistence';

const cleanupBatchId = '01890d57-02d8-7cc1-98a1-000000000001';
const sourcePackageRecordId = '01890d57-02d8-7cc1-98a1-000000000002';
const sourceReleasePublicationId = '01890d57-02d8-7cc1-98a1-000000000003';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const publicOrigin = 'https://workshop-preview.public.blob.example.test';
const privateOrigin = 'https://workshop-preview.private.blob.example.test';
const claimBudget = 4;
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

type ObservedStatement = Readonly<{ query: string; rowCount: number }>;

type PGliteQueryClient = Pick<PGlite, 'query'> & Partial<Pick<PGlite, 'transaction'>>;

/** Records each statement and how many rows it returned to the application. */
function observeRows<Client extends PGliteQueryClient>(
  client: Client,
  statements: ObservedStatement[],
): Client {
  return new Proxy(client, {
    get(target, property) {
      if (property === 'query') {
        return async (...args: Parameters<PGlite['query']>) => {
          const result = await target.query(...args);
          statements.push({ query: args[0], rowCount: result.rows.length });
          return result;
        };
      }
      if (property === 'transaction' && target.transaction) {
        const transaction = target.transaction.bind(target);
        return (operation: Parameters<PGlite['transaction']>[0]) => transaction((inner) => (
          operation(observeRows(inner, statements))
        ));
      }
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
  statements?: ObservedStatement[],
): Promise<Result> {
  if (!statements) {
    return testDatabase.execute((database) => database.transaction(operation));
  }
  const observed = drizzle(observeRows(testDatabase.database, statements), {
    schema: databaseSchema,
  }) as unknown as WorkshopDatabase;
  return observed.transaction(operation);
}

/** Complete cleanup-item rows the application selected, excluding projections. */
function completeItemRowsRead(statements: readonly ObservedStatement[]): number {
  return statements
    .filter(({ query }) => (
      query.startsWith('select ')
      && query.includes('from "workshop_blob_cleanup_items"')
      && query.includes('"pathname"')
    ))
    .reduce((total, { rowCount }) => total + rowCount, 0);
}

/**
 * Seeds a complete mixed-Store handoff with written private objects. Each item
 * keeps its own release pathname so the destination identities stay distinct.
 */
async function seedCleanupBatch(itemCount: number): Promise<void> {
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      insert into workshop_blob_cleanup_batches (
        cleanup_batch_id, source_package_record_id, environment, store,
        store_identity, status, source_publication_count, item_count, run_count,
        requested_at, updated_at
      ) values (
        $1, $2, 'preview', 'mixed', 'workshop-publication-mixed-v1', 'pending',
        1, $3, 0, $4, $4
      )
    `, [cleanupBatchId, sourcePackageRecordId, itemCount, at(-minutes(60))]);
    await testDatabase.database.query(`
      insert into workshop_blob_cleanup_sources (
        cleanup_batch_id, source_release_publication_id
      ) values ($1, $2)
    `, [cleanupBatchId, sourceReleasePublicationId]);
    await testDatabase.database.query(`
      with fixture as (
        select ordinal,
          '01890d57-02d8-7cc1-98a1-' || lpad(to_hex(4096 + ordinal), 12, '0') item_id,
          '01890d57-02d8-7cc1-98a1-' || lpad(to_hex(8192 + ordinal), 12, '0') object_id,
          '1.0.' || ordinal owner_version
        from generate_series(0, $5::integer - 1) ordinal
      ), located as (
        select fixture.*,
          'packages/' || $2::text || '/releases/' || owner_version || '/artifact.dymod' pathname
        from fixture
      )
      insert into workshop_blob_cleanup_items (
        cleanup_item_id, cleanup_batch_id, source_release_publication_id,
        source_object_id, source_object_status, ordinal, build_plan_hash,
        object_inventory_hash, owner_package_record_id, owner_package_id,
        owner_version, kind, environment, store, store_identity,
        public_origin, pathname, url, etag, sha256, byte_length, mime_type,
        content_type, status, attempt_count, created_at, updated_at
      )
      select item_id::uuid, $1::uuid, $3::uuid, object_id::uuid, 'verified', ordinal,
        repeat('b', 64), repeat('c', 64), $2::uuid, $4, owner_version, 'artifact',
        'preview', 'private', 'workshop-preview-blob-private', $6::text, pathname,
        $7::text || '/' || pathname, 'etag-' || ordinal,
        encode(sha256(convert_to('cleanup-object-' || ordinal, 'UTF8')), 'hex'),
        4096 + ordinal, 'application/octet-stream', 'application/octet-stream',
        'pending', 0, $8::timestamptz, $8::timestamptz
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

function claim(
  claimedAt: string,
  statements?: ObservedStatement[],
): Promise<PublicationCleanupClaim> {
  return inTransaction((transaction) => persistence.claimBatch(transaction, {
    cleanupBatchId,
    environment: 'preview',
    maxItemsPerBatch: claimBudget,
    maxWorkflowRunsPerBatch: 4,
    claimedAt,
    staleBefore: new Date(Date.parse(claimedAt) - minutes(5)).toISOString(),
  }), statements);
}

function expectCleanupClaim(
  value: PublicationCleanupClaim,
): Extract<PublicationCleanupClaim, { kind: 'cleanup' }> {
  if (value.kind !== 'cleanup') throw new Error(`Expected a cleanup claim, received ${value.kind}`);
  return value;
}

function recordDeleted(
  claimed: Extract<PublicationCleanupClaim, { kind: 'cleanup' }>,
  item: Extract<PublicationCleanupClaim, { kind: 'cleanup' }>['items'][number],
  deletedAt: string,
) {
  return inTransaction((transaction) => persistence.recordItemDeleted(transaction, {
    cleanupBatchId,
    cleanupItemId: item.cleanupItemId,
    claimUpdatedAt: claimed.claimUpdatedAt,
    expectedAttemptCount: item.attemptCount,
    deletedAt,
  }));
}

function recordFailed(
  claimed: Extract<PublicationCleanupClaim, { kind: 'cleanup' }>,
  item: Extract<PublicationCleanupClaim, { kind: 'cleanup' }>['items'][number],
  failedAt: string,
  nextAttemptAt: string | null,
) {
  return inTransaction((transaction) => persistence.recordItemFailure(transaction, {
    cleanupBatchId,
    cleanupItemId: item.cleanupItemId,
    claimUpdatedAt: claimed.claimUpdatedAt,
    expectedAttemptCount: item.attemptCount,
    failure: nextAttemptAt === null ? terminalItemFailure : retryableItemFailure,
    failedAt,
    nextAttemptAt,
  }));
}

function releaseClaim(
  claimed: Extract<PublicationCleanupClaim, { kind: 'cleanup' }>,
  failedAt: string,
  failure = PUBLICATION_CLEANUP_INCOMPLETE_FAILURE,
) {
  return inTransaction((transaction) => persistence.recordBatchFailure(transaction, {
    cleanupBatchId,
    claimUpdatedAt: claimed.claimUpdatedAt,
    failure,
    failedAt,
  }));
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Drizzle publication cleanup persistence', () => {
  it('drains a 101-object batch while loading each item row only for its own claim', async () => {
    await seedCleanupBatch(101);
    const readPerClaim: number[] = [];
    let deleted = 0;
    let offset = 0;
    for (;;) {
      const statements: ObservedStatement[] = [];
      const claimed = expectCleanupClaim(await claim(at(offset), statements));
      readPerClaim.push(completeItemRowsRead(statements));
      expect(claimed.items.map(({ ordinal }) => ordinal)).toEqual(
        Array.from({ length: Math.min(claimBudget, 101 - deleted) }, (_, index) => deleted + index),
      );
      expect(claimed.items.every(({ status }) => status === 'deleting')).toBe(true);
      expect(claimed.hasMoreItems).toBe(deleted + claimed.items.length < 101);
      expect(claimed.nextAttemptAt).toBeNull();

      for (const item of claimed.items) {
        await expect(recordDeleted(claimed, item, at(offset + 1_000))).resolves.toBe(true);
        deleted += 1;
        // A replayed deletion is idempotent and leaves the counter unchanged.
        await expect(recordDeleted(claimed, item, at(offset + 1_000))).resolves.toBe(false);
        await expect(readBatchCounters()).resolves.toMatchObject({
          status: 'running',
          deleted_item_count: deleted,
          deleted_items: deleted,
        });
      }
      if (!claimed.hasMoreItems) {
        await expect(inTransaction((transaction) => persistence.completeBatch(transaction, {
          cleanupBatchId,
          claimUpdatedAt: claimed.claimUpdatedAt,
          completedAt: at(offset + 2_000),
        }))).resolves.toBe('completed');
        break;
      }
      await expect(releaseClaim(claimed, at(offset + 2_000))).resolves.toBe(true);
      offset += minutes(1);
    }

    // 26 claims load 101 complete item rows in total, rather than rereading
    // the whole batch (101 × 26 = 2,626 rows) on every continuation.
    expect(readPerClaim).toHaveLength(26);
    expect(readPerClaim.every((rows) => rows <= claimBudget)).toBe(true);
    expect(readPerClaim.reduce((total, rows) => total + rows, 0)).toBe(101);
    await expect(readBatchCounters()).resolves.toEqual({
      status: 'succeeded',
      deleted_item_count: 101,
      deleted_items: 101,
    });
    await expect(claim(at(offset + minutes(1)))).resolves.toEqual({ kind: 'completed' });
  });

  it('keeps retry scheduling and the earliest next attempt in the claim summary', async () => {
    await seedCleanupBatch(6);
    const first = expectCleanupClaim(await claim(at(0)));
    expect(first.items.map(({ ordinal }) => ordinal)).toEqual([0, 1, 2, 3]);
    expect(first.hasMoreItems).toBe(true);
    const [zero, one, two, three] = first.items;
    if (!zero || !one || !two || !three) throw new Error('Expected four claimed items');
    await expect(recordDeleted(first, zero, at(1_000))).resolves.toBe(true);
    await expect(recordDeleted(first, one, at(1_000))).resolves.toBe(true);
    await expect(recordFailed(first, three, at(1_000), at(minutes(20)))).resolves.toBe(true);
    await expect(recordFailed(first, two, at(1_000), at(minutes(10)))).resolves.toBe(true);
    await expect(releaseClaim(first, at(2_000), retryableItemFailure)).resolves.toBe(true);

    const second = expectCleanupClaim(await claim(at(minutes(1))));
    expect(second.items.map(({ ordinal }) => ordinal)).toEqual([4, 5]);
    expect(second).toMatchObject({ hasMoreItems: false, nextAttemptAt: at(minutes(10)) });
    for (const item of second.items) {
      await expect(recordDeleted(second, item, at(minutes(1) + 1_000))).resolves.toBe(true);
    }
    await expect(releaseClaim(second, at(minutes(1) + 2_000))).resolves.toBe(true);

    await expect(claim(at(minutes(2)))).resolves.toEqual({
      kind: 'not_due',
      nextAttemptAt: at(minutes(10)),
    });
    await expect(claim(at(minutes(10) - 1))).resolves.toEqual({
      kind: 'not_due',
      nextAttemptAt: at(minutes(10)),
    });

    // A retry is due exactly at its scheduled time and retains its attempt history.
    const retry = expectCleanupClaim(await claim(at(minutes(10))));
    expect(retry.items).toMatchObject([{ ordinal: 2, status: 'deleting', attemptCount: 2 }]);
    expect(retry).toMatchObject({ hasMoreItems: false, nextAttemptAt: at(minutes(20)) });
    await expect(recordDeleted(retry, retry.items[0]!, at(minutes(10) + 1_000))).resolves.toBe(true);
    await expect(releaseClaim(retry, at(minutes(10) + 2_000))).resolves.toBe(true);

    const last = expectCleanupClaim(await claim(at(minutes(21))));
    expect(last.items).toMatchObject([{ ordinal: 3, status: 'deleting', attemptCount: 2 }]);
    expect(last).toMatchObject({ hasMoreItems: false, nextAttemptAt: null });
    await expect(recordDeleted(last, last.items[0]!, at(minutes(21) + 1_000))).resolves.toBe(true);
    await expect(inTransaction((transaction) => persistence.completeBatch(transaction, {
      cleanupBatchId,
      claimUpdatedAt: last.claimUpdatedAt,
      completedAt: at(minutes(21) + 2_000),
    }))).resolves.toBe('completed');
    await expect(readBatchCounters()).resolves.toEqual({
      status: 'succeeded',
      deleted_item_count: 6,
      deleted_items: 6,
    });
  });

  it('fails closed when a retryable batch has an undeleted item with no retry time', async () => {
    await seedCleanupBatch(1);
    const claimed = expectCleanupClaim(await claim(at(0)));
    await expect(recordFailed(claimed, claimed.items[0]!, at(1_000), null)).resolves.toBe(true);
    await expect(releaseClaim(claimed, at(2_000), retryableItemFailure)).resolves.toBe(true);
    await expect(claim(at(minutes(1)))).rejects.toThrow(
      'Retryable publication cleanup batch has no eligible item',
    );
  });

  it('keeps the independent counter-integrity trigger behind the deletion increment', async () => {
    await seedCleanupBatch(5);
    const claimed = expectCleanupClaim(await claim(at(0)));
    const [first, second] = claimed.items;
    if (!first || !second) throw new Error('Expected claimed items');
    await expect(recordDeleted(claimed, first, at(1_000))).resolves.toBe(true);

    await expect(testDatabase.database.query(`
      update workshop_blob_cleanup_batches
      set deleted_item_count = deleted_item_count + 1
      where cleanup_batch_id = $1
    `, [cleanupBatchId])).rejects.toMatchObject({
      code: '23514',
      message: expect.stringContaining('counters must match'),
    });

    // A counter corrupted outside the guarded path makes the next increment
    // fail at commit, rolling the item transition back with it.
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_blob_cleanup_batches set deleted_item_count = 2
        where cleanup_batch_id = $1
      `, [cleanupBatchId]);
    });
    await expect(recordDeleted(claimed, second, at(1_000))).rejects.toMatchObject({
      code: '23514',
      message: expect.stringContaining('counters must match'),
    });
    await expect(testDatabase.database.query<{ status: string }>(
      'select status from workshop_blob_cleanup_items where cleanup_item_id = $1',
      [second.cleanupItemId],
    )).resolves.toMatchObject({ rows: [{ status: 'deleting' }] });
  });
});
