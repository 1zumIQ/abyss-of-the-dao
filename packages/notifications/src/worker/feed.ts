import 'server-only';

import { z } from 'zod';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import {
  NOTIFICATION_ADMIN_PAGE_SIZE,
  NOTIFICATION_PAGE_SIZE,
  NOTIFICATION_WINDOW_SIZE,
  adminAnnouncementPageCodec,
  adminAnnouncementQueryCodec,
  adminMessagePageCodec,
  adminMessageQueryCodec,
  adminNotificationCodec,
  adminNotificationListCodec,
  createNotificationCommandCodec,
  deleteNotificationCommandCodec,
  deleteNotificationResultCodec,
  editNotificationCommandCodec,
  notificationErrorCodec,
  notificationFeedRequestSchema,
  notificationPollSchema,
  type AdminNotification,
  type AdminNotificationCursor,
  type NotificationContent,
  type NotificationDetailResponse,
  type NotificationFeedPage,
  type NotificationFeedRequest,
  type NotificationPoll,
  type NotificationRow,
} from '@daoyuan/notifications/contracts';

import { logNotificationFailure } from './diagnostics';
import {
  NotificationDomainError,
  assertInitialNotificationDeadline,
  assertNotificationEdit,
  isSameNotificationContent,
  rankPollOptions,
  validateNotificationVote,
} from './rules';
import { NotificationSocketObject, type NotificationConnection } from './socket-object';

const storedPollsCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: z.array(notificationPollSchema) });

type NotificationEnvironment = Readonly<{
  NOTIFICATION_USER: Readonly<{ idFromName(name: string): { toString(): string } }>;
}>;

const ROW_COLUMNS = 'id, recipient, title, poll_count, published_at, closes_at, sort_at, revision';
type RowColumns = Readonly<{
  id: string;
  recipient: string | null;
  title: string;
  poll_count: number;
  published_at: number;
  closes_at: number | null;
  sort_at: number;
  revision: number;
}>;
type StoredNotification = RowColumns & Readonly<{ body: string; polls: string }>;

function toRow(columns: RowColumns): NotificationRow {
  return {
    id: columns.id,
    title: columns.title,
    audience: columns.recipient === null ? 'global' : 'personal',
    pollCount: columns.poll_count,
    publishedAt: columns.published_at,
    closesAt: columns.closes_at,
    revision: columns.revision,
  };
}

function readPolls(stored: StoredNotification): NotificationPoll[] {
  return storedPollsCodec.decodeJson(stored.polls).data;
}

function toContent(stored: StoredNotification): NotificationContent {
  return { title: stored.title, body: stored.body, polls: readPolls(stored), closesAt: stored.closes_at };
}

function toAdmin(stored: StoredNotification): AdminNotification {
  return {
    ...toContent(stored),
    id: stored.id,
    audience: stored.recipient === null ? 'global' : 'personal',
    publishedAt: stored.published_at,
    contentRevision: stored.revision,
  };
}

/** A LIKE pattern matching the text anywhere, with its wildcards escaped by a backslash. */
function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/gu, (character) => `\\${character}`)}%`;
}

type AdminFilter = Readonly<{ clauses: string[]; bindings: (string | number)[] }>;

function cursorFilter(cursor: AdminNotificationCursor | null): AdminFilter {
  return cursor === null
    ? { clauses: [], bindings: [] }
    : { clauses: ['(published_at, id) < (?, ?)'], bindings: [cursor.publishedAt, cursor.id] };
}

function accountTag(account: string): string {
  return `a:${account}`;
}

/** Discord ID to the account key both sockets and personal rows use. */
export function notificationAccountKey(environment: NotificationEnvironment, discordId: string): string {
  return environment.NOTIFICATION_USER.idFromName(`discord:${discordId}`).toString();
}

/**
 * The single authority for notice content, polls and ballots. Every visibility
 * decision goes through `visibleRow`, so a personal notice never reaches a
 * connection of another account.
 */
export class NotificationFeed extends NotificationSocketObject<NotificationEnvironment, NotificationFeedRequest> {
  protected override readonly requestSchema = notificationFeedRequestSchema;

  constructor(context: DurableObjectState, environment: NotificationEnvironment) {
    super(context, environment);
    context.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        recipient TEXT,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        polls TEXT NOT NULL,
        poll_count INTEGER NOT NULL,
        published_at INTEGER NOT NULL,
        closes_at INTEGER,
        sort_at INTEGER NOT NULL,
        revision INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS notifications_order ON notifications (sort_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS notifications_audience ON notifications (recipient, sort_at DESC, id DESC);
      -- Administration lists announcements and personal messages apart, by publication time.
      CREATE INDEX IF NOT EXISTS notifications_announcements ON notifications (published_at DESC, id DESC) WHERE recipient IS NULL;
      CREATE INDEX IF NOT EXISTS notifications_personal ON notifications (published_at DESC, id DESC) WHERE recipient IS NOT NULL;
      CREATE TABLE IF NOT EXISTS ballot_selections (
        notification_id TEXT NOT NULL,
        poll_id TEXT NOT NULL,
        account TEXT NOT NULL,
        option_id TEXT NOT NULL,
        PRIMARY KEY (notification_id, poll_id, account, option_id)
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS ballot_selections_account ON ballot_selections (account, notification_id, poll_id);
    `);
  }

  protected override tags(connection: NotificationConnection): string[] {
    return [accountTag(connection.account)];
  }

  protected override hello(connection: NotificationConnection): NotificationFeedPage {
    return this.page(connection.account, NOTIFICATION_WINDOW_SIZE, null);
  }

  protected override handle(request: NotificationFeedRequest, connection: NotificationConnection): unknown {
    const { account } = connection;
    switch (request.op) {
      case 'snapshot': return this.hello(connection);
      case 'page': return this.page(account, NOTIFICATION_PAGE_SIZE, request.before);
      case 'detail': {
        const stored = this.visibleRow(request.notificationId, account);
        return this.detail(stored, readPolls(stored), account);
      }
      case 'vote': return this.vote(request.notificationId, account, request.vote);
    }
  }

  private page(account: string, limit: number, before: NotificationFeedPage['next']): NotificationFeedPage {
    const sql = this.ctx.storage.sql;
    const after = before === null ? '' : 'AND (sort_at, id) < (?, ?)';
    const bindings = before === null ? [] : [before.sortAt, before.id];
    const candidates = limit + 1;
    const rows = sql.exec<RowColumns>(
      `SELECT * FROM (
         SELECT ${ROW_COLUMNS} FROM notifications WHERE recipient IS NULL ${after} ORDER BY sort_at DESC, id DESC LIMIT ?
       )
       UNION ALL
       SELECT * FROM (
         SELECT ${ROW_COLUMNS} FROM notifications WHERE recipient = ? ${after} ORDER BY sort_at DESC, id DESC LIMIT ?
       )
       ORDER BY sort_at DESC, id DESC LIMIT ?`,
      ...bindings, candidates, account, ...bindings, candidates, candidates,
    ).toArray();
    const visible = rows.slice(0, limit);
    const last = visible.at(-1);
    const participated = this.participation(account);
    return {
      rows: visible.map((row) => ({ ...toRow(row), participatedPolls: participated.get(row.id) ?? 0 })),
      next: rows.length > limit && last ? { sortAt: last.sort_at, id: last.id } : null,
      now: Date.now(),
    };
  }

  private participation(account: string): Map<string, number> {
    const rows = this.ctx.storage.sql.exec<Readonly<{ notification_id: string; polls: number }>>(
      `SELECT notification_id, COUNT(DISTINCT poll_id) AS polls FROM ballot_selections
       WHERE account = ? GROUP BY notification_id`,
      account,
    ).toArray();
    return new Map(rows.map((row) => [row.notification_id, row.polls]));
  }

  private stored(id: string): StoredNotification | undefined {
    return this.ctx.storage.sql.exec<StoredNotification>('SELECT * FROM notifications WHERE id = ?', id).toArray()[0];
  }

  /** The one audience check: strangers cannot tell a personal notice exists. */
  private visibleRow(id: string, account: string): StoredNotification {
    const stored = this.stored(id);
    if (!stored || (stored.recipient !== null && stored.recipient !== account)) throw new NotificationDomainError('NOT_FOUND');
    return stored;
  }

  /** Aggregates plus this account's own ballot; never other accounts' selections. */
  private detail(stored: StoredNotification, polls: readonly NotificationPoll[], account: string): NotificationDetailResponse {
    const { id } = stored;
    const sql = this.ctx.storage.sql;
    // Option IDs are only unique within their poll, so every lookup keys on both.
    const votes = new Map<string, Map<string, number>>();
    for (const row of sql.exec<Readonly<{ poll_id: string; option_id: string; votes: number }>>(
      'SELECT poll_id, option_id, COUNT(*) AS votes FROM ballot_selections WHERE notification_id = ? GROUP BY poll_id, option_id',
      id,
    )) {
      const poll = votes.get(row.poll_id) ?? new Map<string, number>();
      votes.set(row.poll_id, poll.set(row.option_id, row.votes));
    }
    const voters = new Map(sql.exec<Readonly<{ poll_id: string; voters: number }>>(
      'SELECT poll_id, COUNT(DISTINCT account) AS voters FROM ballot_selections WHERE notification_id = ? GROUP BY poll_id',
      id,
    ).toArray().map((row) => [row.poll_id, row.voters]));
    const own = new Set(sql.exec<Readonly<{ poll_id: string; option_id: string }>>(
      'SELECT poll_id, option_id FROM ballot_selections WHERE notification_id = ? AND account = ?',
      id, account,
    ).toArray().map((row) => `${row.poll_id}:${row.option_id}`));
    const pollDetails = polls.map((poll) => ({
      ...poll,
      options: rankPollOptions(poll, votes.get(poll.id) ?? new Map<string, number>()),
      selectedOptionIds: poll.options.filter((option) => own.has(`${poll.id}:${option.id}`)).map((option) => option.id),
      voterCount: voters.get(poll.id) ?? 0,
    }));
    return {
      id: stored.id,
      title: stored.title,
      body: stored.body,
      closesAt: stored.closes_at,
      polls: pollDetails,
      audience: stored.recipient === null ? 'global' : 'personal',
      contentRevision: stored.revision,
      participatedPolls: pollDetails.filter((poll) => poll.selectedOptionIds.length > 0).length,
    };
  }

  /** Replaces one current ballot; tabs of the same account learn their new progress. */
  private vote(
    id: string,
    account: string,
    command: Extract<NotificationFeedRequest, { op: 'vote' }>['vote'],
  ): NotificationDetailResponse {
    const sql = this.ctx.storage.sql;
    const details = this.ctx.storage.transactionSync(() => {
      const stored = this.visibleRow(id, account);
      const polls = readPolls(stored);
      const selected = validateNotificationVote(
        { contentRevision: stored.revision, closesAt: stored.closes_at, polls },
        command,
        Date.now(),
      );
      sql.exec(
        'DELETE FROM ballot_selections WHERE notification_id = ? AND poll_id = ? AND account = ?',
        id, command.pollId, account,
      );
      for (const optionId of selected) {
        sql.exec(
          'INSERT INTO ballot_selections (notification_id, poll_id, account, option_id) VALUES (?, ?, ?, ?)',
          id, command.pollId, account, optionId,
        );
      }
      return this.detail(stored, polls, account);
    });
    this.broadcast(
      JSON.stringify({ type: 'voted', id, participatedPolls: details.participatedPolls }),
      accountTag(account),
    );
    return details;
  }

  private announce(frame: object, recipient: string | null): void {
    this.broadcast(JSON.stringify(frame), recipient === null ? undefined : accountTag(recipient));
  }

  /** Administration RPC. Commands and results are versioned across independent deployments. */
  adminList(page: number): unknown {
    const offset = page * NOTIFICATION_PAGE_SIZE;
    const rows = this.ctx.storage.sql.exec<RowColumns>(
      `SELECT ${ROW_COLUMNS} FROM notifications ORDER BY sort_at DESC, id DESC LIMIT ? OFFSET ?`,
      NOTIFICATION_PAGE_SIZE + 1, offset,
    ).toArray();
    return adminNotificationListCodec.encode({
      items: rows.slice(0, NOTIFICATION_PAGE_SIZE).map((row) => {
        const { id, title, audience } = toRow(row);
        return { id, title, audience };
      }),
      page,
      hasMore: rows.length > NOTIFICATION_PAGE_SIZE,
    });
  }

  /**
   * Site-wide notices by publication time, so an open poll no longer rises above newer
   * notices. Read share is not reported: marks live in each reader's own object.
   */
  adminAnnouncements(rawQuery: unknown): unknown {
    return this.adminResult('admin_announcements', undefined, () => {
      const { data: query } = adminAnnouncementQueryCodec.decode(rawQuery);
      const now = Date.now();
      const clauses = ['recipient IS NULL'];
      const bindings: (string | number)[] = [];
      if (query.search !== '') { clauses.push("title LIKE ? ESCAPE '\\'"); bindings.push(containsPattern(query.search)); }
      if (query.polls === 'none') clauses.push('poll_count = 0');
      if (query.polls === 'open') { clauses.push('poll_count > 0 AND closes_at > ?'); bindings.push(now); }
      if (query.polls === 'ended') { clauses.push('poll_count > 0 AND closes_at <= ?'); bindings.push(now); }
      const rows = this.adminPage<RowColumns>(ROW_COLUMNS, { clauses, bindings }, query.cursor);
      return adminAnnouncementPageCodec.encode({
        ...rows,
        items: rows.items.map((row) => ({
          id: row.id,
          title: row.title,
          pollCount: row.poll_count,
          closesAt: row.closes_at,
          publishedAt: row.published_at,
          edited: row.revision > 1,
        })),
        now,
        tabs: this.adminTabs(),
      });
    });
  }

  /** Personal notices by publication time. */
  adminMessages(rawQuery: unknown): unknown {
    return this.adminResult('admin_messages', undefined, () => {
      const { data: query } = adminMessageQueryCodec.decode(rawQuery);
      const rows = this.adminPage<RowColumns>(ROW_COLUMNS, { clauses: ['recipient IS NOT NULL'], bindings: [] }, query.cursor);
      return adminMessagePageCodec.encode({
        ...rows,
        items: rows.items.map((row) => ({ id: row.id, title: row.title, publishedAt: row.published_at })),
        now: Date.now(),
        tabs: this.adminTabs(),
      });
    });
  }

  /**
   * One administration page: the rows after the cursor, the next cursor and the matching
   * total. The audience clause comes first and literally, so its partial index serves the order.
   */
  private adminPage<Row extends Readonly<{ id: string; published_at: number }>>(
    columns: string,
    filter: AdminFilter,
    cursor: AdminNotificationCursor | null,
  ): Readonly<{ items: Row[]; next: AdminNotificationCursor | null; total: number }> {
    const sql = this.ctx.storage.sql;
    const after = cursorFilter(cursor);
    const where = (clauses: readonly string[]) => clauses.join(' AND ');
    const rows = sql.exec<Row>(
      `SELECT ${columns} FROM notifications WHERE ${where([...filter.clauses, ...after.clauses])}
       ORDER BY published_at DESC, id DESC LIMIT ?`,
      ...filter.bindings, ...after.bindings, NOTIFICATION_ADMIN_PAGE_SIZE + 1,
    ).toArray();
    const total = sql.exec<Readonly<{ total: number }>>(
      `SELECT COUNT(*) AS total FROM notifications WHERE ${where(filter.clauses)}`,
      ...filter.bindings,
    ).one().total;
    const items = rows.slice(0, NOTIFICATION_ADMIN_PAGE_SIZE);
    const last = items.at(-1);
    return {
      items,
      next: rows.length > NOTIFICATION_ADMIN_PAGE_SIZE && last ? { publishedAt: last.published_at, id: last.id } : null,
      total,
    };
  }

  private adminTabs() {
    const sql = this.ctx.storage.sql;
    const count = (audience: string) => sql.exec<Readonly<{ total: number }>>(
      `SELECT COUNT(*) AS total FROM notifications WHERE ${audience}`,
    ).one().total;
    return { announcements: count('recipient IS NULL'), personal: count('recipient IS NOT NULL') };
  }

  adminGet(id: string): unknown {
    return this.adminResult('admin_get', id, () => {
      const stored = this.stored(id);
      if (!stored) throw new NotificationDomainError('NOT_FOUND');
      return adminNotificationCodec.encode(toAdmin(stored));
    });
  }

  /** The admin form keeps one ID per create intent, so a retry returns the first result. */
  adminCreate(rawCommand: unknown): unknown {
    return this.adminResult('admin_create', undefined, () => {
      const { data: command } = createNotificationCommandCodec.decode(rawCommand);
      const existing = this.stored(command.notificationId);
      if (existing) return adminNotificationCodec.encode(toAdmin(existing));
      const now = Date.now();
      assertInitialNotificationDeadline(command, now);
      const recipient = command.audience.type === 'global'
        ? null
        : notificationAccountKey(this.env, command.audience.recipientDiscordId);
      this.ctx.storage.sql.exec(
        `INSERT INTO notifications (id, recipient, title, body, polls, poll_count, published_at, closes_at, sort_at, revision)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        command.notificationId, recipient, command.title, command.body, storedPollsCodec.encodeJson(command.polls),
        command.polls.length, now, command.closesAt, command.closesAt ?? now,
      );
      const stored = this.stored(command.notificationId)!;
      this.announce({ type: 'upsert', row: toRow(stored) }, recipient);
      return adminNotificationCodec.encode(toAdmin(stored));
    });
  }

  adminEdit(id: string, rawCommand: unknown): unknown {
    return this.adminResult('admin_edit', id, () => {
      const { data: command } = editNotificationCommandCodec.decode(rawCommand);
      const stored = this.stored(id);
      if (!stored) throw new NotificationDomainError('NOT_FOUND');
      const current = toContent(stored);
      // A retried edit that already applied is a success, not a conflict.
      if (isSameNotificationContent(current, command)) return adminNotificationCodec.encode(toAdmin(stored));
      if (command.expectedContentRevision !== stored.revision) throw new NotificationDomainError('CONTENT_REVISION_CONFLICT');
      assertNotificationEdit(current, command, Date.now());
      this.ctx.storage.sql.exec(
        `UPDATE notifications SET title = ?, body = ?, polls = ?, closes_at = ?, sort_at = ?, revision = revision + 1 WHERE id = ?`,
        command.title, command.body, storedPollsCodec.encodeJson(command.polls), command.closesAt,
        command.closesAt ?? stored.published_at, id,
      );
      const updated = this.stored(id)!;
      this.announce({ type: 'upsert', row: toRow(updated) }, updated.recipient);
      return adminNotificationCodec.encode(toAdmin(updated));
    });
  }

  adminRemove(id: string, rawCommand: unknown): unknown {
    return this.adminResult('admin_remove', id, () => {
      const { data: command } = deleteNotificationCommandCodec.decode(rawCommand);
      const stored = this.stored(id);
      // A retry after a lost response finds the work already done.
      if (!stored) return deleteNotificationResultCodec.encode({ id });
      if (command.expectedContentRevision !== stored.revision) throw new NotificationDomainError('CONTENT_REVISION_CONFLICT');
      this.ctx.storage.transactionSync(() => {
        this.ctx.storage.sql.exec('DELETE FROM ballot_selections WHERE notification_id = ?', id);
        this.ctx.storage.sql.exec('DELETE FROM notifications WHERE id = ?', id);
      });
      this.announce({ type: 'remove', id }, stored.recipient);
      return deleteNotificationResultCodec.encode({ id });
    });
  }

  /** Expected rejections are results; anything else is logged here and rethrown to the caller. */
  private adminResult(operation: string, notificationId: string | undefined, run: () => unknown): unknown {
    try {
      return run();
    } catch (error) {
      if (error instanceof NotificationDomainError) return notificationErrorCodec.encode({ code: error.code });
      logNotificationFailure(operation, error, notificationId === undefined ? {} : { notificationId });
      throw error;
    }
  }
}
