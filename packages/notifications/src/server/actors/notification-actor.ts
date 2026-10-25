import 'server-only';

import { createHash } from 'node:crypto';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import {
  NOTIFICATION_SHARED_FEED_NAME,
  adminNotificationCodec,
  createNotificationCommandCodec,
  deleteNotificationCommandCodec,
  deleteNotificationResultCodec,
  dismissNotificationResultCodec,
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
  decodeNotificationRequest,
  getEditableNotificationContent,
  getNotificationStage,
  isSameNotificationContent,
  NotificationDomainError,
  validateNotificationVote,
} from '../rules';
import {
  accountRequestCodec,
  acknowledgeCodec,
  notificationDiscoveryMetadataCodec,
  notificationDeletionCodec,
  notificationInboxName,
  notificationOwnerCodec,
  participatedPollsCodec,
  readStageCodec,
  referenceLookupCodec,
  storedNotificationBallotCodec,
  type StoredNotification,
  type StoredNotificationBallot,
} from '../contracts';
import { logNotificationFailure, type NotificationFailureRecorder } from '../diagnostics';
import { NotificationSocketActor } from './socket-actor';
import type { NotificationActorEnvironment } from './environment';

const DISCOVERY_RETRY_DELAY_MS = 30_000;
const BALLOT_SIGNAL_INTERVAL_MS = 1_000;
// Cloudflare retries a throwing alarm() up to six times with backoff.
const ALARM_MAX_RETRIES = 6;

type NotificationAlarmPhase =
  | 'read_state'
  | 'deletion_recovery'
  | 'discovery_recovery'
  | 'deadline_signal'
  | 'deadline_schedule';

function audienceAuthorizer(audience: StoredNotification['audience']): (accountKey: string) => boolean {
  return audience.type === 'global'
    ? () => true
    : (accountKey) => audience.recipientAccountKey === accountKey;
}

/**
 * The owner of one notification, its ballots and deletion. The deploying
 * Worker registers a subclass that supplies its failure recorder.
 */
export abstract class NotificationActor<
  Env extends NotificationActorEnvironment = NotificationActorEnvironment,
> extends NotificationSocketActor<Env> {
  protected abstract readonly failures: NotificationFailureRecorder;
  // Ballots change only through this single-threaded instance; writes clear it.
  private decodedBallots: StoredNotificationBallot[] | null = null;
  private ballotSignalAt = Number.NEGATIVE_INFINITY;
  private ballotSignal: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS notification_owner (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1), document TEXT NOT NULL
    ); CREATE TABLE IF NOT EXISTS notification_ballots (
      account_key TEXT NOT NULL, poll_id TEXT NOT NULL, ballot TEXT NOT NULL,
      PRIMARY KEY (account_key, poll_id)
    ); CREATE TABLE IF NOT EXISTS notification_deletion (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1), document TEXT NOT NULL
    )`);
  }

  private errorResult(operation: string, error: unknown) {
    if (error instanceof NotificationDomainError) return notificationErrorCodec.encode({ code: error.code });
    // Record the original exception before RPC crosses the process boundary.
    logNotificationFailure(this.failures, {
      surface: 'actor', operation, notificationId: this.ctx.id.name, actorId: this.ctx.id.toString(),
    }, error);
    throw error;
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

  private deletion() {
    const row = this.ctx.storage.sql.exec<{ document: string }>(
      'SELECT document FROM notification_deletion WHERE singleton = 1',
    ).toArray()[0];
    return row ? notificationDeletionCodec.decodeJson(row.document).data : null;
  }

  private saveOwner(owner: ReturnType<typeof notificationOwnerCodec.decode>['data']) {
    this.ctx.storage.sql.exec(`INSERT INTO notification_owner (singleton, document) VALUES (1, ?)
      ON CONFLICT(singleton) DO UPDATE SET document = excluded.document`, notificationOwnerCodec.encodeJson(owner));
  }

  protected override socketAuthorizer(): (accountKey: string) => boolean {
    const owner = this.owner();
    return owner ? audienceAuthorizer(owner.notification.audience) : () => false;
  }

  private authorized(account: unknown) {
    const { accountKey } = decodeNotificationRequest(accountRequestCodec, account).data;
    const notification = this.notification();
    if (!audienceAuthorizer(notification.audience)(accountKey)) throw new NotificationDomainError('FORBIDDEN');
    return { accountKey, notification };
  }

  private inbox(accountKey: string) {
    return this.env.InboxActor.get(this.env.InboxActor.idFromString(accountKey));
  }

  private async currentReadStage(accountKey: string, notificationId: string) {
    const result: unknown = await this.inbox(accountKey).readStage(notificationId);
    return readStageCodec.decode(result).data;
  }

  private ballots() {
    this.decodedBallots ??= this.ctx.storage.sql.exec<{ ballot: string }>('SELECT ballot FROM notification_ballots')
      .toArray().map((row) => storedNotificationBallotCodec.decodeJson(row.ballot).data);
    return this.decodedBallots;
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
    await this.scheduleRecovery(notification.closesAt);
    const metadata = notificationDiscoveryMetadataCodec.encode(createNotificationDiscoveryMetadata(notification));
    await this.env.SharedFeedActor.getByName(NOTIFICATION_SHARED_FEED_NAME).upsert(metadata);
    if (notification.audience.type === 'personal') {
      await this.inbox(notification.audience.recipientAccountKey).upsert(metadata);
    }
    return notification.contentRevision;
  }

  private async signalAudience(notification: Pick<StoredNotification, 'audience'>) {
    if (notification.audience.type === 'global') {
      await this.env.SharedFeedActor.getByName(NOTIFICATION_SHARED_FEED_NAME).changed();
    } else {
      await this.inbox(notification.audience.recipientAccountKey).changed();
    }
  }

  private async advisorySignals(accountKey?: string) {
    // A closed socket or unavailable advisory dispatch cannot invalidate the
    // already committed mutation. HTTP reads recover every missed signal.
    try {
      if (accountKey) {
        this.signalBallotViewers();
        await this.inbox(accountKey).changed();
      } else {
        this.changed();
        await this.signalAudience(this.notification());
      }
    } catch { /* Advisory delivery recovers on the next authoritative read. */ }
  }

  private signalBallotViewers() {
    // Every viewer rereads details on a signal, so a burst of votes signals at
    // once and then at most once per interval, ending with the latest ballots.
    if (this.ballotSignal) return;
    const signal = () => {
      this.ballotSignal = null;
      this.ballotSignalAt = Date.now();
      try { this.changed(); } catch { /* Advisory delivery recovers on the next authoritative read. */ }
    };
    const delay = this.ballotSignalAt + BALLOT_SIGNAL_INTERVAL_MS - Date.now();
    if (delay <= 0) signal();
    else this.ballotSignal = setTimeout(signal, delay);
  }

  private async scheduleDeadline(reconciledRevision: number) {
    // A delayed successful RPC cannot cancel the recovery of a later edit or
    // deletion that committed while it was waiting on discovery storage.
    const current = this.owner()?.notification;
    if (!current || current.contentRevision !== reconciledRevision) return;
    const { closesAt } = current;
    if (closesAt !== null && closesAt > Date.now()) await this.ctx.storage.setAlarm(closesAt);
    else await this.ctx.storage.deleteAlarm();
  }

  private scheduleRecovery(closesAt: number | null = this.owner()?.notification.closesAt ?? null) {
    const now = Date.now();
    const retryAt = now + DISCOVERY_RETRY_DELAY_MS;
    return this.ctx.storage.setAlarm(closesAt !== null && closesAt > now ? Math.min(closesAt, retryAt) : retryAt);
  }

  async adminGet() {
    try { return this.adminProjection(this.notification()); } catch (error) { return this.errorResult('admin_get', error); }
  }

  async create(input: unknown) {
    try {
      const command = decodeNotificationRequest(createNotificationCommandCodec, input).data;
      if (!this.env.NotificationActor.idFromName(command.notificationId).equals(this.ctx.id)) {
        throw new NotificationDomainError('INVALID_REQUEST');
      }
      const audience: StoredNotification['audience'] = command.audience.type === 'global' ? { type: 'global' } : {
        type: 'personal',
        recipientAccountKey: this.env.InboxActor.idFromName(notificationInboxName(command.audience.recipientDiscordId)).toString(),
      };
      const fingerprint = createHash('sha256').update(canonicalizeJson({
        notificationId: command.notificationId,
        ...getEditableNotificationContent(command),
        audience,
      })).digest('hex');
      await this.scheduleRecovery(this.owner()?.notification.closesAt ?? command.closesAt);
      this.ctx.storage.transactionSync(() => {
        if (this.deletion()) throw new NotificationDomainError('NOT_FOUND');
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
      try {
        const revision = await this.reconcileDiscovery();
        await this.scheduleDeadline(revision);
      } catch (error) {
        // The scheduled Alarm retries discovery; the caller sees a retryable code.
        logNotificationFailure(this.failures, {
          surface: 'actor', operation: 'create_discovery', recovered: true, notificationId: command.notificationId,
        }, error);
        return notificationErrorCodec.encode({ code: 'DISCOVERY_UPDATE_FAILED' });
      }
      await this.advisorySignals();
      return this.adminProjection(this.notification());
    } catch (error) { return this.errorResult('create', error); }
  }

  async edit(input: unknown) {
    try {
      const command = decodeNotificationRequest(editNotificationCommandCodec, input).data;
      await this.scheduleRecovery();
      let notificationId: string | undefined;
      const outcome = this.ctx.storage.transactionSync((): NotificationErrorCode | null => {
        const owner = this.owner();
        if (!owner) throw new NotificationDomainError('NOT_FOUND');
        const current = owner.notification;
        notificationId = current.id;
        if (isSameNotificationContent(current, command)) return null;
        if (current.contentRevision !== command.expectedContentRevision) return 'CONTENT_REVISION_CONFLICT';
        assertNotificationEdit(current, command, Date.now());
        this.saveOwner({
          ...owner,
          notification: { ...current, ...getEditableNotificationContent(command), contentRevision: current.contentRevision + 1 },
        });
        return null;
      });
      try {
        const revision = await this.reconcileDiscovery();
        await this.scheduleDeadline(revision);
      } catch (error) {
        logNotificationFailure(this.failures, { surface: 'actor', operation: 'edit_discovery', recovered: true, notificationId }, error);
        return notificationErrorCodec.encode({ code: outcome ?? 'DISCOVERY_UPDATE_FAILED' });
      }
      await this.advisorySignals();
      return outcome ? notificationErrorCodec.encode({ code: outcome }) : this.adminProjection(this.notification());
    } catch (error) { return this.errorResult('edit', error); }
  }

  async remove(input: unknown) {
    try {
      const command = decodeNotificationRequest(deleteNotificationCommandCodec, input).data;
      const candidate = this.deletion() ?? this.notification();
      if (candidate.contentRevision !== command.expectedContentRevision) throw new NotificationDomainError('CONTENT_REVISION_CONFLICT');
      // Persist recovery before making the owner inaccessible. If scheduling
      // fails, the SQL transaction must not commit an unrecoverable deletion.
      await this.scheduleRecovery();
      const deleted = this.ctx.storage.transactionSync(() => {
        const previous = this.deletion();
        const { id, audience, contentRevision } = previous ?? this.notification();
        if (contentRevision !== command.expectedContentRevision) throw new NotificationDomainError('CONTENT_REVISION_CONFLICT');
        if (previous) return previous;
        const deletion = { id, audience, contentRevision };
        this.ctx.storage.sql.exec('INSERT INTO notification_deletion (singleton, document) VALUES (1, ?)', notificationDeletionCodec.encodeJson(deletion));
        this.ctx.storage.sql.exec('DELETE FROM notification_owner; DELETE FROM notification_ballots');
        this.decodedBallots = null;
        return deletion;
      });
      if (this.ballotSignal) {
        clearTimeout(this.ballotSignal);
        this.ballotSignal = null;
      }
      if (!await this.finishDeletion(deleted)) return notificationErrorCodec.encode({ code: 'DISCOVERY_UPDATE_FAILED' });
      return deleteNotificationResultCodec.encode({ id: deleted.id });
    } catch (error) { return this.errorResult('remove', error); }
  }

  private async finishDeletion(deleted: ReturnType<typeof notificationDeletionCodec.decode>['data']): Promise<boolean> {
    this.notifyConnections(audienceAuthorizer(deleted.audience));
    try {
      const lookup = referenceLookupCodec.encode({ id: deleted.id });
      await this.env.SharedFeedActor.getByName(NOTIFICATION_SHARED_FEED_NAME).remove(lookup);
      if (deleted.audience.type === 'personal') await this.inbox(deleted.audience.recipientAccountKey).remove(lookup);
    } catch (error) {
      // The durable deletion Alarm retries cross-Actor cleanup.
      logNotificationFailure(this.failures, {
        surface: 'actor', operation: 'remove_discovery', recovered: true, notificationId: deleted.id,
      }, error);
      return false;
    }
    await this.ctx.storage.deleteAlarm();
    try { await this.signalAudience(deleted); } catch { /* Authoritative reads recover missed signals. */ }
    return true;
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
    } catch (error) { return this.errorResult('details', error); }
  }

  async participation(account: unknown) {
    try {
      const { accountKey } = this.authorized(account);
      const { count } = this.ctx.storage.sql.exec<{ count: number }>(
        'SELECT COUNT(*) AS count FROM notification_ballots WHERE account_key = ?', accountKey,
      ).toArray()[0];
      return participatedPollsCodec.encode(count);
    } catch (error) { return this.errorResult('participation', error); }
  }

  async vote(account: unknown, input: unknown) {
    try {
      const { accountKey, notification } = this.authorized(account);
      const command = decodeNotificationRequest(voteNotificationCommandCodec, input).data;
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
        this.decodedBallots = null;
        return current;
      });
      const details = notificationDetailsCodec.encode(createNotificationDetails(
        committedNotification, this.ballots(), accountKey, lastReadStage, Date.now(),
      ));
      this.ctx.waitUntil(this.advisorySignals(accountKey));
      return details;
    } catch (error) { return this.errorResult('vote', error); }
  }

  async acknowledge(account: unknown, input: unknown) {
    try {
      const { accountKey, notification } = this.authorized(account);
      const command = decodeNotificationRequest(readNotificationCommandCodec, input).data;
      assertDisplayedNotificationStage(command.stage, getNotificationStage(notification, Date.now()));
      const result: unknown = await this.inbox(accountKey).acknowledge(acknowledgeCodec.encode({ notificationId: notification.id, stage: command.stage }));
      const lastReadStage = readStageCodec.decode(result).data;
      return notificationDetailsCodec.encode(createNotificationDetails(
        this.notification(), this.ballots(), accountKey, lastReadStage, Date.now(),
      ));
    } catch (error) { return this.errorResult('acknowledge', error); }
  }

  async dismiss(account: unknown) {
    try {
      const { accountKey, notification } = this.authorized(account);
      const now = Date.now();
      if (notification.closesAt !== null && notification.closesAt > now) throw new NotificationDomainError('POLL_OPEN');
      await this.inbox(accountKey).dismiss(acknowledgeCodec.encode({
        notificationId: notification.id, stage: getNotificationStage(notification, now),
      }));
      return dismissNotificationResultCodec.encode({ id: notification.id, dismissed: true });
    } catch (error) { return this.errorResult('dismiss', error); }
  }

  override async alarm(alarmInfo?: AlarmInvocationInfo): Promise<void> {
    let phase: NotificationAlarmPhase = 'read_state';
    let notificationId: string | undefined;
    try {
      const deleted = this.deletion();
      if (deleted) {
        notificationId = deleted.id;
        phase = 'deletion_recovery';
        // Keep the next recovery durable before cross-Actor cleanup can fail.
        await this.scheduleRecovery(null);
        await this.finishDeletion(deleted);
        return;
      }
      const owner = this.owner();
      if (!owner) return;
      notificationId = owner.notification.id;
      let revision: number;
      try { revision = await this.reconcileDiscovery(); } catch (error) {
        phase = 'discovery_recovery';
        try { await this.scheduleRecovery(); } catch (scheduleError) {
          // Keep the reconciliation failure that made recovery necessary.
          throw new AggregateError(
            [error, scheduleError],
            'Notification discovery failed and its recovery was not scheduled',
            { cause: scheduleError },
          );
        }
        logNotificationFailure(this.failures, {
          surface: 'actor', operation: 'reconcile_discovery', recovered: true, notificationId,
        }, error);
        return;
      }
      const notification = this.owner()?.notification;
      if (!notification || notification.contentRevision !== revision) return;
      // A failed cross-Actor deadline dispatch is retried by the platform's
      // bounded Alarm retries. Server-time read stages never depend on delivery.
      phase = 'deadline_signal';
      this.changed();
      await this.signalAudience(notification);
      phase = 'deadline_schedule';
      await this.scheduleDeadline(revision);
    } catch (error) {
      // Only this record survives the last platform retry; the rethrow keeps
      // the retry itself and the failed invocation.
      const retryCount = alarmInfo?.retryCount;
      logNotificationFailure(this.failures, {
        surface: 'actor',
        operation: `alarm_${phase}`,
        notificationId,
        actorId: this.ctx.id.toString(),
        alarm: {
          retryCount: retryCount ?? null,
          finalAttempt: retryCount === undefined ? null : retryCount >= ALARM_MAX_RETRIES,
        },
        retrying: retryCount !== undefined && retryCount < ALARM_MAX_RETRIES,
      }, error);
      throw error;
    }
  }
}
