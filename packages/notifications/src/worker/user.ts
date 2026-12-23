import 'server-only';

import * as Effect from 'effect/Effect';

import {
  NOTIFICATION_MARK_LIMIT,
  NOTIFICATION_SHARED_FEED_NAME,
  notificationUserRequestSchema,
  type NotificationMark,
  type NotificationUserFrame,
  type NotificationUserRequest,
  type NotificationUserSnapshot,
} from '@daoyuan/notifications/contracts';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { withFailurePhase } from '@daoyuan/monitoring/effect';

import { logNotificationFailure } from './diagnostics';
import type { NotificationFeed } from './feed';
import { NotificationSocketObject } from './socket-object';

type NotificationUserEnvironment = Readonly<{
  NOTIFICATION_FEED: DurableObjectNamespace<NotificationFeed>;
}>;

type MarkRow = Readonly<{ id: string; read_stage: number; dismissed: number }>;

function toMark(row: MarkRow): NotificationMark {
  return { id: row.id, readStage: row.read_stage as NotificationMark['readStage'], dismissed: row.dismissed === 1 };
}

/**
 * One account's read and dismiss marks. It does not know notice contents or
 * deadlines: a tampered client can only silence or hide its own reminders.
 */
export class NotificationUser extends NotificationSocketObject<NotificationUserEnvironment, NotificationUserRequest, NotificationUserFrame> {
  protected override readonly channel = 'user';
  protected override readonly requestSchema = notificationUserRequestSchema;

  constructor(context: DurableObjectState, environment: NotificationUserEnvironment) {
    super(context, environment);
    context.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS marks (
        id TEXT PRIMARY KEY,
        read_stage INTEGER NOT NULL,
        dismissed INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS marks_updated ON marks (updated_at DESC, id);
    `);
  }

  protected override hello(): Extract<NotificationUserFrame, { type: 'hello' }> {
    return { type: 'hello', ...this.snapshot() };
  }

  protected override handle(request: NotificationUserRequest): unknown {
    switch (request.op) {
      case 'snapshot': return this.snapshot();
      case 'read': return this.write(request.notificationId, request.stage, null);
      case 'dismiss': return this.write(request.notificationId, request.stage, 1);
      case 'restore': return this.write(request.notificationId, 0, 0);
    }
  }

  private snapshot(): NotificationUserSnapshot {
    const rows = this.ctx.storage.sql.exec<MarkRow>(
      'SELECT id, read_stage, dismissed FROM marks ORDER BY updated_at DESC, id LIMIT ?',
      NOTIFICATION_MARK_LIMIT,
    ).toArray();
    return { marks: rows.map(toMark), now: Date.now() };
  }

  /** Monotonic stage, so an older tab can never undo a newer acknowledgement. */
  private write(id: string, stage: number, dismissed: number | null): NotificationMark {
    const sql = this.ctx.storage.sql;
    const row = sql.exec<MarkRow>(
      `INSERT INTO marks (id, read_stage, dismissed, updated_at) VALUES (?1, ?2, COALESCE(?3, 0), ?4)
       ON CONFLICT (id) DO UPDATE SET
         read_stage = MAX(read_stage, excluded.read_stage),
         dismissed = COALESCE(?3, dismissed),
         updated_at = excluded.updated_at
       RETURNING id, read_stage, dismissed`,
      id, stage, dismissed, Date.now(),
    ).one();
    sql.exec(
      'DELETE FROM marks WHERE id NOT IN (SELECT id FROM marks ORDER BY updated_at DESC, id LIMIT ?)',
      NOTIFICATION_MARK_LIMIT,
    );
    const mark = toMark(row);
    this.broadcast({ type: 'mark', mark });
    this.forward(mark);
    return mark;
  }

  /**
   * Tells the feed, after answering, so administration can show whether a personal message was
   * read. This object is named by its account key; the feed ignores marks for anything else.
   */
  private forward(mark: NotificationMark): void {
    const feed = this.env.NOTIFICATION_FEED.getByName(NOTIFICATION_SHARED_FEED_NAME);
    const account = this.ctx.id.toString();
    this.ctx.waitUntil(runPromise(portStep(() => feed.recordMark(account, mark)).pipe(
      withFailurePhase('notification_mark_forward'),
      Effect.catch((error) => Effect.sync(() => {
        logNotificationFailure('mark_forward', error, { channel: this.channel, account, notificationId: mark.id });
      })),
    )));
  }
}
