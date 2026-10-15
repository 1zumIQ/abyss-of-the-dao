import 'server-only';

import {
  adminNotificationListCodec,
  NOTIFICATION_PAGE_SIZE,
  notificationErrorCodec,
  notificationIdSchema,
  notificationListQuerySchema,
} from '@daoyuan/notifications/contracts';
import {
  acknowledgeCodec,
  discoveryPageCodec,
  discoveryQueryCodec,
  inboxListViewCodec,
  notificationDiscoveryMetadataCodec,
  readRecordsCodec,
  readStageCodec,
  referenceExistsCodec,
  referenceLookupCodec,
  unreadCountCodec,
  unreadCountQueryCodec,
  type NotificationDiscoveryMetadata,
  type NotificationLastReadStage,
} from '@/modules/notifications/server/contracts';
import { NotificationSocketActor } from './socket-actor';

function initializeReferences(storage: DurableObjectStorage) {
  storage.sql.exec(`CREATE TABLE IF NOT EXISTS notification_references (
    id TEXT PRIMARY KEY, audience TEXT NOT NULL, published_at INTEGER NOT NULL,
    closes_at INTEGER, revision INTEGER NOT NULL, metadata TEXT NOT NULL
  ); CREATE TABLE IF NOT EXISTS notification_removals (id TEXT PRIMARY KEY)`);
}

type DiscoveryQuery = ReturnType<typeof discoveryQueryCodec.decode>['data'];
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

function referencePage(storage: DurableObjectStorage, data: DiscoveryQuery, globalOnly: boolean) {
  const rows = storage.sql.exec<{ metadata: string }>(`SELECT metadata
    FROM notification_references ${globalOnly ? "WHERE audience='global'" : ''}
    ORDER BY CASE WHEN closes_at IS NOT NULL AND closes_at <= ? THEN closes_at
    ELSE published_at END DESC, id ASC LIMIT ? OFFSET ?`, data.now, data.limit, data.offset).toArray();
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
    const stage = row.closes_at !== null && row.closes_at <= data.now ? 2 : 1;
    if ((reads.get(row.id) ?? 0) < stage) count += 1;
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

function readRecords(storage: DurableObjectStorage) {
  const rows = storage.sql.exec<{ notification_id: string; stage: NotificationLastReadStage }>(
    'SELECT notification_id, stage FROM notification_reads',
  ).toArray();
  return rows.map((row) => ({ notificationId: row.notification_id, stage: row.stage }));
}

export class SharedFeedActor extends NotificationSocketActor {
  constructor(ctx: DurableObjectState, env: CloudflareEnv) {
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
    return discoveryPageCodec.encode({ items: referencePage(this.ctx.storage, discoveryQueryCodec.decode(input).data, true) });
  }

  async unreadCount(input: unknown) {
    return unreadCountCodec.encode(countUnread(this.ctx.storage, unreadCountQueryCodec.decode(input).data, true));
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
    }, false);
    return adminNotificationListCodec.encode({
      items: metadata.slice(0, NOTIFICATION_PAGE_SIZE).map(({ id, title, audience }) => ({ id, title, audience })),
      page,
      hasMore: metadata.length > NOTIFICATION_PAGE_SIZE,
    });
  }
}

export class InboxActor extends NotificationSocketActor {
  constructor(ctx: DurableObjectState, env: CloudflareEnv) {
    super(ctx, env);
    initializeReferences(ctx.storage);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS notification_reads (
      notification_id TEXT PRIMARY KEY, stage INTEGER NOT NULL
    )`);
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
    return inboxListViewCodec.encode({
      items: referencePage(this.ctx.storage, discoveryQueryCodec.decode(input).data, false),
      reads: readRecords(this.ctx.storage),
    });
  }

  async unreadCount(input: unknown) {
    return unreadCountCodec.encode(countUnread(this.ctx.storage, unreadCountQueryCodec.decode(input).data, false));
  }

  async contains(input: unknown) {
    return referenceExistsCodec.encode(containsReference(this.ctx.storage, referenceLookupCodec.decode(input).data.id, false));
  }

  async readRecords() {
    return readRecordsCodec.encode(readRecords(this.ctx.storage));
  }

  async readStage(notificationId: string) {
    notificationIdSchema.parse(notificationId);
    return readStageCodec.encode(storedReadStage(this.ctx.storage, notificationId));
  }

  async acknowledge(input: unknown) {
    const { data } = acknowledgeCodec.decode(input);
    this.ctx.storage.sql.exec(`INSERT INTO notification_reads (notification_id, stage) VALUES (?, ?)
      ON CONFLICT(notification_id) DO UPDATE SET stage = MAX(notification_reads.stage, excluded.stage)`,
    data.notificationId, data.stage);
    this.changed();
    return readStageCodec.encode(storedReadStage(this.ctx.storage, data.notificationId));
  }
}
