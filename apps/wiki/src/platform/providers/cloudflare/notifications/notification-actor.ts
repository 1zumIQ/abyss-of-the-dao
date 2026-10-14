import 'server-only';

import { createHash } from 'node:crypto';
import { z } from 'zod';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import {
  adminNotificationCodec,
  createNotificationCommandCodec,
  editNotificationCommandCodec,
  notificationDetailsCodec,
  notificationErrorCodec,
  readNotificationCommandCodec,
  voteNotificationCommandCodec,
  type NotificationErrorCode,
} from '@daoyuan/notifications/contracts';
import {
  assertDisplayedNotificationStage,
  assertInitialNotificationDeadline,
  assertNotificationEdit,
  createNotificationDetails,
  createNotificationDiscoveryMetadata,
  createNotificationSummary,
  getEditableNotificationContent,
  getNotificationStage,
  isSameNotificationContent,
  NotificationDomainError,
  validateNotificationVote,
} from '@/modules/notifications/server/rules';
import {
  accountRequestCodec,
  acknowledgeCodec,
  notificationDiscoveryMetadataCodec,
  notificationOwnerCodec,
  notificationSummaryCodec,
  readStageCodec,
  storedNotificationBallotCodec,
  summaryRequestCodec,
  type StoredNotification,
} from '@/modules/notifications/server/contracts';
import { NotificationSocketActor } from './socket-actor';

function errorResult(error: unknown) {
  if (error instanceof NotificationDomainError) return notificationErrorCodec.encode({ code: error.code });
  if (error instanceof z.ZodError) return notificationErrorCodec.encode({ code: 'INVALID_REQUEST' });
  throw error;
}

export class NotificationActor extends NotificationSocketActor {
  constructor(ctx: DurableObjectState, env: CloudflareEnv) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS notification_owner (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1), document TEXT NOT NULL
    ); CREATE TABLE IF NOT EXISTS notification_ballots (
      account_key TEXT NOT NULL, poll_id TEXT NOT NULL, ballot TEXT NOT NULL,
      PRIMARY KEY (account_key, poll_id)
    )`);
  }

  private owner() {
    const row = this.ctx.storage.sql.exec<{ document: string }>(
      'SELECT document FROM notification_owner WHERE singleton = 1',
    ).toArray()[0];
    return row ? notificationOwnerCodec.decodeJson(row.document).data : null;
  }

  private notification(): StoredNotification {
    const owner = this.owner();
    if (!owner) throw new NotificationDomainError('NOT_FOUND');
    return owner.notification;
  }

  private saveOwner(owner: ReturnType<typeof notificationOwnerCodec.decode>['data']) {
    this.ctx.storage.sql.exec(`INSERT INTO notification_owner (singleton, document) VALUES (1, ?)
      ON CONFLICT(singleton) DO UPDATE SET document = excluded.document`, notificationOwnerCodec.encodeJson(owner));
  }

  protected override socketAuthorizer(): (accountKey: string) => boolean {
    const owner = this.owner();
    if (!owner) return () => false;
    const { audience } = owner.notification;
    return audience.type === 'global'
      ? () => true
      : (accountKey) => audience.recipientAccountKey === accountKey;
  }

  private authorizedAccount(accountKey: string) {
    const notification = this.notification();
    if (notification.audience.type === 'personal' && notification.audience.recipientAccountKey !== accountKey) {
      throw new NotificationDomainError('FORBIDDEN');
    }
    return { accountKey, notification };
  }

  private authorized(account: unknown) {
    return this.authorizedAccount(accountRequestCodec.decode(account).data.accountKey);
  }

  private inbox(accountKey: string) {
    return this.env.InboxActor.get(this.env.InboxActor.idFromString(accountKey));
  }

  private async currentReadStage(accountKey: string, notificationId: string) {
    const result: unknown = await this.inbox(accountKey).readStage(notificationId);
    return readStageCodec.decode(result).data;
  }

  private ballots(accountKey?: string) {
    const rows = accountKey
      ? this.ctx.storage.sql.exec<{ ballot: string }>('SELECT ballot FROM notification_ballots WHERE account_key = ?', accountKey).toArray()
      : this.ctx.storage.sql.exec<{ ballot: string }>('SELECT ballot FROM notification_ballots').toArray();
    return rows.map((row) => storedNotificationBallotCodec.decodeJson(row.ballot).data);
  }

  private adminProjection(notification: StoredNotification) {
    return adminNotificationCodec.encode({
      ...getEditableNotificationContent(notification),
      id: notification.id,
      publishedAt: notification.publishedAt,
      contentRevision: notification.contentRevision,
      audience: notification.audience.type,
    });
  }

  private async reconcileDiscovery() {
    // Always reread after the local commit. A retry repairs current content,
    // never the original command or an older concurrent edit.
    const notification = this.notification();
    const metadata = notificationDiscoveryMetadataCodec.encode(createNotificationDiscoveryMetadata(notification));
    await this.env.SharedFeedActor.getByName('site').upsert(metadata);
    if (notification.audience.type === 'personal') {
      await this.inbox(notification.audience.recipientAccountKey).upsert(metadata);
    }
  }

  private async signalAudience(notification: StoredNotification) {
    if (notification.audience.type === 'global') {
      await this.env.SharedFeedActor.getByName('site').changed();
    } else {
      await this.inbox(notification.audience.recipientAccountKey).changed();
    }
  }

  private async advisorySignals(accountKey?: string) {
    // A closed socket or unavailable advisory dispatch cannot invalidate the
    // already committed mutation. HTTP reads recover every missed signal.
    try {
      this.changed();
      if (accountKey) await this.inbox(accountKey).changed();
      else await this.signalAudience(this.notification());
    } catch { /* Advisory delivery recovers on the next authoritative read. */ }
  }

  private async scheduleDeadline() {
    const { closesAt } = this.notification();
    if (closesAt !== null && closesAt > Date.now()) await this.ctx.storage.setAlarm(closesAt);
  }

  async adminGet() {
    try { return this.adminProjection(this.notification()); } catch (error) { return errorResult(error); }
  }

  async create(input: unknown) {
    try {
      const command = createNotificationCommandCodec.decode(input).data;
      if (!this.env.NotificationActor.idFromName(command.notificationId).equals(this.ctx.id)) {
        throw new NotificationDomainError('INVALID_REQUEST');
      }
      const audience: StoredNotification['audience'] = command.audience.type === 'global' ? { type: 'global' } : {
        type: 'personal',
        recipientAccountKey: this.env.InboxActor.idFromName(`discord:${command.audience.recipientDiscordId}`).toString(),
      };
      const fingerprint = createHash('sha256').update(canonicalizeJson({
        notificationId: command.notificationId,
        ...getEditableNotificationContent(command),
        audience,
      })).digest('hex');
      this.ctx.storage.transactionSync(() => {
        const existing = this.owner();
        if (existing) {
          if (existing.initialFingerprint !== fingerprint) throw new NotificationDomainError('CREATE_INTENT_CONFLICT');
          return;
        }
        assertInitialNotificationDeadline(command, Date.now());
        this.saveOwner({
          initialFingerprint: fingerprint,
          notification: {
            ...getEditableNotificationContent(command), id: command.notificationId,
            audience, publishedAt: Date.now(), contentRevision: 1,
          },
        });
      });
      await this.scheduleDeadline();
      try { await this.reconcileDiscovery(); } catch { return notificationErrorCodec.encode({ code: 'DISCOVERY_UPDATE_FAILED' }); }
      await this.advisorySignals();
      return this.adminProjection(this.notification());
    } catch (error) { return errorResult(error); }
  }

  async edit(input: unknown) {
    try {
      const command = editNotificationCommandCodec.decode(input).data;
      const outcome = this.ctx.storage.transactionSync((): NotificationErrorCode | null => {
        const owner = this.owner();
        if (!owner) throw new NotificationDomainError('NOT_FOUND');
        const current = owner.notification;
        if (isSameNotificationContent(current, command)) return null;
        if (current.contentRevision !== command.expectedContentRevision) return 'CONTENT_REVISION_CONFLICT';
        assertNotificationEdit(current, command, Date.now());
        this.saveOwner({
          ...owner,
          notification: { ...current, ...getEditableNotificationContent(command), contentRevision: current.contentRevision + 1 },
        });
        return null;
      });
      await this.scheduleDeadline();
      try { await this.reconcileDiscovery(); } catch {
        return notificationErrorCodec.encode({ code: outcome ?? 'DISCOVERY_UPDATE_FAILED' });
      }
      await this.advisorySignals();
      return outcome ? notificationErrorCodec.encode({ code: outcome }) : this.adminProjection(this.notification());
    } catch (error) { return errorResult(error); }
  }

  async details(account: unknown) {
    try {
      const { accountKey, notification } = this.authorized(account);
      const lastReadStage = await this.currentReadStage(accountKey, notification.id);
      // Reread content after RPC so the returned revision and current ballots
      // describe one synchronous owner snapshot.
      return notificationDetailsCodec.encode(createNotificationDetails(
        this.notification(), this.ballots(), accountKey, lastReadStage, Date.now(),
      ));
    } catch (error) { return errorResult(error); }
  }

  async summary(input: unknown) {
    try {
      const { accountKey, lastReadStage } = summaryRequestCodec.decode(input).data;
      const { notification } = this.authorizedAccount(accountKey);
      return notificationSummaryCodec.encode(createNotificationSummary(
        createNotificationDiscoveryMetadata(notification), lastReadStage, this.ballots(accountKey).length, Date.now(),
      ));
    } catch (error) { return errorResult(error); }
  }

  async vote(account: unknown, input: unknown) {
    try {
      const { accountKey, notification } = this.authorized(account);
      const command = voteNotificationCommandCodec.decode(input).data;
      // Complete the only external read before saving a ballot. Once committed,
      // the response must not depend on Inbox availability or signal delivery.
      const lastReadStage = await this.currentReadStage(accountKey, notification.id);
      const committedNotification = this.ctx.storage.transactionSync(() => {
        const current = this.notification();
        const selectedOptionIds = validateNotificationVote(current, command, Date.now());
        const ballot = { accountKey, pollId: command.pollId, selectedOptionIds };
        this.ctx.storage.sql.exec(`INSERT INTO notification_ballots (account_key, poll_id, ballot) VALUES (?, ?, ?)
          ON CONFLICT(account_key, poll_id) DO UPDATE SET ballot=excluded.ballot`,
        accountKey, command.pollId, storedNotificationBallotCodec.encodeJson(ballot));
        return current;
      });
      const details = notificationDetailsCodec.encode(createNotificationDetails(
        committedNotification, this.ballots(), accountKey, lastReadStage, Date.now(),
      ));
      this.ctx.waitUntil(this.advisorySignals(accountKey));
      return details;
    } catch (error) { return errorResult(error); }
  }

  async acknowledge(account: unknown, input: unknown) {
    try {
      const { accountKey, notification } = this.authorized(account);
      const command = readNotificationCommandCodec.decode(input).data;
      assertDisplayedNotificationStage(command.stage, getNotificationStage(notification, Date.now()));
      const result: unknown = await this.inbox(accountKey).acknowledge(acknowledgeCodec.encode({ notificationId: notification.id, stage: command.stage }));
      const lastReadStage = readStageCodec.decode(result).data;
      return notificationDetailsCodec.encode(createNotificationDetails(
        this.notification(), this.ballots(), accountKey, lastReadStage, Date.now(),
      ));
    } catch (error) { return errorResult(error); }
  }

  override async alarm(): Promise<void> {
    const notification = this.owner()?.notification;
    if (!notification || notification.closesAt === null) return;
    if (notification.closesAt > Date.now()) {
      await this.ctx.storage.setAlarm(notification.closesAt);
      return;
    }
    this.changed();
    // A failed cross-Actor deadline dispatch is retried by the platform's
    // bounded Alarm retries. Server-time read stages never depend on delivery.
    await this.signalAudience(notification);
  }
}
