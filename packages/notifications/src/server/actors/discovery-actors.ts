import 'server-only';

import {
  adminNotificationListCodec,
  NOTIFICATION_PAGE_SIZE,
  notificationErrorCodec,
  notificationIdSchema,
  notificationListQuerySchema,
  notificationTimestampSchema,
} from '@daoyuan/notifications/contracts';
import {
  acknowledgeCodec,
  discoveryPageCodec,
  discoveryQueryCodec,
  feedDiscoveryQueryCodec,
  inboxListViewCodec,
  inboxUnreadStateCodec,
  notificationDiscoveryMetadataCodec,
  readStageCodec,
  referenceExistsCodec,
  referenceLookupCodec,
  unreadCountCodec,
  unreadCountQueryCodec,
  unreadTargetsCodec,
  type NotificationDiscoveryMetadata,
  type NotificationLastReadStage,
} from '../contracts';
import { getNotificationStage } from '../rules';
import { NotificationSocketActor } from './socket-actor';
import type { NotificationActorEnvironment } from './environment';

function initializeReferences(storage: DurableObjectStorage) {
  storage.sql.exec(`CREATE TABLE IF NOT EXISTS notification_references (
    id TEXT PRIMARY KEY, audience TEXT NOT NULL, published_at INTEGER NOT NULL,
    closes_at INTEGER, revision INTEGER NOT NULL, metadata TEXT NOT NULL
  ); CREATE TABLE IF NOT EXISTS notification_removals (id TEXT PRIMARY KEY)`);
}

type DiscoveryQuery = ReturnType<typeof discoveryQueryCodec.decode>['data'];
type FeedDiscoveryQuery = ReturnType<typeof feedDiscoveryQueryCodec.decode>['data'];
type ReferenceQuery =
  | (DiscoveryQuery & { scope: 'inbox' | 'admin' })
  | (FeedDiscoveryQuery & { scope: 'global' });
type UnreadCountQuery = ReturnType<typeof unreadCountQueryCodec.decode>['data'];

function upsertReference(
  storage: DurableObjectStorage,
  data: NotificationDiscoveryMetadata,
) {
  // A delayed edit/create RPC must not recreate a removed discovery reference.
  if (storage.sql.exec('SELECT id FROM notification_removals WHERE id = ?', data.id).toArray().length > 0) return;
  storage.sql.exec(`INSERT INTO notification_references
    (id, audience, published_at, closes_at, revision, metadata) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET audience=excluded.audience,
    published_at=excluded.published_at, closes_at=excluded.closes_at,
    revision=excluded.revision, metadata=excluded.metadata
    WHERE notification_references.revision <= excluded.revision`,
  data.id, data.audience, data.publishedAt, data.closesAt, data.contentRevision,
  notificationDiscoveryMetadataCodec.encodeJson(data));
}

function removeReference(storage: DurableObjectStorage, input: unknown) {
  const { id } = referenceLookupCodec.decode(input).data;
  storage.transactionSync(() => {
    storage.sql.exec('INSERT OR IGNORE INTO notification_removals (id) VALUES (?)', id);
    storage.sql.exec('DELETE FROM notification_references WHERE id = ?', id);
  });
}

function referencePage(storage: DurableObjectStorage, query: ReferenceQuery) {
  let readOrder = '';
  const readBindings: string[] = [];
  if (query.scope === 'global') {
    const readNotificationIds: string[] = [];
    const readResultIds: string[] = [];
    for (const read of query.reads) {
      if (read.stage >= 1) readNotificationIds.push(read.notificationId);
      if (read.stage === 2) readResultIds.push(read.notificationId);
    }
    readOrder = `WHEN r.closes_at IS NULL AND r.id IN (SELECT value FROM json_each(?)) THEN 2
      WHEN r.closes_at IS NOT NULL AND r.id IN (SELECT value FROM json_each(?)) THEN 2`;
    readBindings.push(JSON.stringify(readNotificationIds), JSON.stringify(readResultIds));
  } else if (query.scope === 'inbox') {
    readOrder = `WHEN r.closes_at IS NULL AND COALESCE(read.stage, 0) >= 1 THEN 2
      WHEN r.closes_at IS NOT NULL AND read.stage = 2 THEN 2`;
  }
  const consumerOrder = query.scope === 'admin' ? '' : `CASE WHEN r.closes_at > ? THEN 0
    ${readOrder}
    ELSE 1 END,`;
  // Discovery metadata stays opaque until after LIMIT.
  const rows = storage.sql.exec<{ metadata: string }>(`SELECT r.metadata
    FROM notification_references AS r${query.scope === 'inbox' ? ' LEFT JOIN notification_reads AS read ON read.notification_id = r.id' : ''}
    ${query.scope === 'global' ? "WHERE r.audience = 'global'" : ''}
    ORDER BY ${consumerOrder}
    CASE WHEN r.closes_at IS NOT NULL AND r.closes_at <= ? THEN r.closes_at
    ELSE r.published_at END DESC, r.id ASC LIMIT ? OFFSET ?`,
    ...(query.scope === 'admin' ? [] : [query.now, ...readBindings]),
    query.now, query.limit, query.offset).toArray();
  return rows.map((row) => notificationDiscoveryMetadataCodec.decodeJson(row.metadata).data);
}

function countUnread(storage: DurableObjectStorage, data: UnreadCountQuery, globalOnly: boolean) {
  const reads = new Map(data.reads.map((read) => [read.notificationId, read.stage]));
  let count = 0;
  // Only compact discovery metadata is scanned. Bodies, polls and ballots stay
  // in their owner and pagination never copies them into account inboxes.
  for (const row of storage.sql.exec<{ id: string; closes_at: number | null }>(
    `SELECT id, closes_at FROM notification_references ${globalOnly ? "WHERE audience='global'" : ''}`,
  )) {
    if ((reads.get(row.id) ?? 0) < getNotificationStage({ closesAt: row.closes_at }, data.now)) count += 1;
  }
  return count;
}

function containsReference(storage: DurableObjectStorage, id: string, globalOnly: boolean) {
  const rows = storage.sql.exec(`SELECT id FROM notification_references
    WHERE id = ? ${globalOnly ? "AND audience='global'" : ''} LIMIT 1`, id).toArray();
  return rows.length > 0;
}

function storedReadStage(storage: DurableObjectStorage, notificationId: string) {
  const row = storage.sql.exec<{ stage: NotificationLastReadStage }>(
    'SELECT stage FROM notification_reads WHERE notification_id = ?', notificationId,
  ).toArray()[0];
  return row?.stage ?? 0;
}

function acknowledgeRead(storage: DurableObjectStorage, read: { notificationId: string; stage: number }) {
  storage.sql.exec(`INSERT INTO notification_reads (notification_id, stage) VALUES (?, ?)
    ON CONFLICT(notification_id) DO UPDATE SET stage = MAX(notification_reads.stage, excluded.stage)`,
  read.notificationId, read.stage);
}

function readRecords(storage: DurableObjectStorage) {
  const rows = storage.sql.exec<{ notification_id: string; stage: NotificationLastReadStage }>(
    'SELECT notification_id, stage FROM notification_reads',
  ).toArray();
  return rows.map((row) => ({ notificationId: row.notification_id, stage: row.stage }));
}

function dismissalRecords(storage: DurableObjectStorage) {
  return storage.sql.exec<{ notification_id: string }>(
    'SELECT notification_id FROM notification_dismissals',
  ).toArray().map((row) => row.notification_id);
}

export class SharedFeedActor<
  Env extends NotificationActorEnvironment = NotificationActorEnvironment,
> extends NotificationSocketActor<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    initializeReferences(ctx.storage);
  }

  async upsert(input: unknown): Promise<void> {
    upsertReference(this.ctx.storage, notificationDiscoveryMetadataCodec.decode(input).data);
  }

  async remove(input: unknown): Promise<void> {
    removeReference(this.ctx.storage, input);
  }

  async discovery(input: unknown) {
    return discoveryPageCodec.encode({ items: referencePage(this.ctx.storage, { ...feedDiscoveryQueryCodec.decode(input).data, scope: 'global' }) });
  }

  /** Retains the shipped read-snapshot query for callers from earlier Wiki deployments. */
  async unreadCount(input: unknown) {
    return unreadCountCodec.encode(countUnread(this.ctx.storage, unreadCountQueryCodec.decode(input).data, true));
  }

  async unreadTargets(now: number) {
    notificationTimestampSchema.parse(now);
    const rows = this.ctx.storage.sql.exec<{ id: string; closes_at: number | null }>(
      "SELECT id, closes_at FROM notification_references WHERE audience = 'global'",
    );
    return unreadTargetsCodec.encode({
      now,
      notifications: Array.from(rows, (row) => ({
        notificationId: row.id,
        stage: getNotificationStage({ closesAt: row.closes_at }, now),
      })),
    });
  }

  async contains(input: unknown) {
    return referenceExistsCodec.encode(containsReference(this.ctx.storage, referenceLookupCodec.decode(input).data.id, true));
  }

  async adminList(page: number) {
    const query = notificationListQuerySchema.safeParse({ page });
    if (!query.success) return notificationErrorCodec.encode({ code: 'INVALID_REQUEST' });
    const metadata = referencePage(this.ctx.storage, {
      offset: page * NOTIFICATION_PAGE_SIZE,
      limit: NOTIFICATION_PAGE_SIZE + 1,
      now: Date.now(),
      scope: 'admin',
    });
    return adminNotificationListCodec.encode({
      items: metadata.slice(0, NOTIFICATION_PAGE_SIZE).map(({ id, title, audience }) => ({ id, title, audience })),
      page,
      hasMore: metadata.length > NOTIFICATION_PAGE_SIZE,
    });
  }
}

export class InboxActor<
  Env extends NotificationActorEnvironment = NotificationActorEnvironment,
> extends NotificationSocketActor<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    initializeReferences(ctx.storage);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS notification_reads (
      notification_id TEXT PRIMARY KEY, stage INTEGER NOT NULL
    ); CREATE TABLE IF NOT EXISTS notification_dismissals (notification_id TEXT PRIMARY KEY)`);
  }

  protected override socketAuthorizer(): (accountKey: string) => boolean {
    const ownerAccountKey = this.ctx.id.toString();
    return (accountKey) => ownerAccountKey === accountKey;
  }

  async upsert(input: unknown): Promise<void> {
    const metadata = notificationDiscoveryMetadataCodec.decode(input).data;
    if (metadata.audience !== 'personal') throw new Error('Personal inbox requires a personal notice');
    upsertReference(this.ctx.storage, metadata);
  }

  async remove(input: unknown): Promise<void> {
    removeReference(this.ctx.storage, input);
  }

  async listView(input: unknown) {
    const query = discoveryQueryCodec.decode(input).data;
    const reads = readRecords(this.ctx.storage);
    return inboxListViewCodec.encode({
      items: referencePage(this.ctx.storage, { ...query, scope: 'inbox' }),
      reads,
      dismissals: dismissalRecords(this.ctx.storage),
    });
  }

  async contains(input: unknown) {
    return referenceExistsCodec.encode(containsReference(this.ctx.storage, referenceLookupCodec.decode(input).data.id, false));
  }

  /** Retains the shipped snapshot RPC for callers from earlier Wiki deployments. */
  async unreadState(now: number) {
    notificationTimestampSchema.parse(now);
    const reads = readRecords(this.ctx.storage);
    return inboxUnreadStateCodec.encode({
      reads,
      unreadCount: countUnread(this.ctx.storage, { now, reads }, false),
    });
  }

  async countUnread(input: unknown) {
    const { now, notifications } = unreadTargetsCodec.decode(input).data;
    const rows = this.ctx.storage.sql.exec<{ count: number }>(`SELECT COUNT(*) AS count
      FROM (
        SELECT id AS notification_id,
          CASE WHEN closes_at <= ? THEN 2 ELSE 1 END AS stage
        FROM notification_references
        UNION ALL
        SELECT json_extract(value, '$.notificationId'), json_extract(value, '$.stage')
        FROM json_each(?)
      ) AS target
      LEFT JOIN notification_reads AS read ON read.notification_id = target.notification_id
      WHERE COALESCE(read.stage, 0) < target.stage`, now, JSON.stringify(notifications)).toArray();
    return unreadCountCodec.encode(rows[0]!.count);
  }

  async readStage(notificationId: string) {
    notificationIdSchema.parse(notificationId);
    return readStageCodec.encode(storedReadStage(this.ctx.storage, notificationId));
  }

  async clearDismissed(notificationId: string): Promise<void> {
    notificationIdSchema.parse(notificationId);
    this.ctx.storage.sql.exec('DELETE FROM notification_dismissals WHERE notification_id = ?', notificationId);
    this.changed();
  }

  async acknowledge(input: unknown) {
    const { data } = acknowledgeCodec.decode(input);
    acknowledgeRead(this.ctx.storage, data);
    this.changed();
    return readStageCodec.encode(storedReadStage(this.ctx.storage, data.notificationId));
  }

  /** Acknowledges the displayed stage and hides the notice as one write with one signal. */
  async dismiss(input: unknown): Promise<void> {
    const { data } = acknowledgeCodec.decode(input);
    this.ctx.storage.transactionSync(() => {
      acknowledgeRead(this.ctx.storage, data);
      this.ctx.storage.sql.exec('INSERT OR IGNORE INTO notification_dismissals (notification_id) VALUES (?)', data.notificationId);
    });
    this.changed();
  }
}
