import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  adminNotificationCodec,
  adminNotificationListCodec,
  createNotificationCommandCodec,
  deleteNotificationCommandCodec,
  deleteNotificationResultCodec,
  dismissNotificationResultCodec,
  editNotificationCommandCodec,
  notificationChangedSignalCodec,
  notificationErrorCodec,
  voteNotificationCommandCodec,
  type NotificationContent,
} from '@daoyuan/notifications/contracts';
import {
  accountRequestCodec,
  connectionAttachmentCodec,
  discoveryQueryCodec,
  inboxListViewCodec,
  notificationDiscoveryMetadataCodec,
  participatedPollsCodec,
  referenceExistsCodec,
  referenceLookupCodec,
} from '../contracts';
import { SharedFeedActor, InboxActor } from './discovery-actors';
import type { NotificationActorEnvironment } from './environment';
import { testNotificationFailures } from '../../../testing/failure-recorder';
import { NotificationActor as NotificationOwnerActor } from './notification-actor';

/** The owner Actor as a deployment registers it, with the test failure recorder. */
class NotificationActor extends NotificationOwnerActor {
  protected override readonly failures = testNotificationFailures;
}

// Keep SQL, owner, discovery and socket authorization real; only the Actors
// transport needs a workerd process.
vi.mock('@cloudflare/actors', () => ({
  Actor: class {
    sockets = { connections: new Map<string, WebSocket>() };
    constructor(protected ctx: DurableObjectState, protected env: NotificationActorEnvironment) {}
  },
}));

const databases: DatabaseSync[] = [];
afterEach(() => {
  for (const database of databases.splice(0)) database.close();
  vi.restoreAllMocks();
});

/** Recovered cross-Actor failures are intentional warnings, never error records. */
function captureRecoveries() {
  const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  return () => warnings.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
}

function identity(name: string) {
  return { name, toString: () => name, equals: (other: { toString(): string }) => other.toString() === name };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((complete) => { resolve = complete; });
  return { promise, resolve };
}

function delayNextUpsert(feed: SharedFeedActor) {
  const entered = deferred();
  const release = deferred();
  const upsert = feed.upsert.bind(feed);
  const mutation = vi.spyOn(feed, 'upsert').mockImplementationOnce(async (input) => {
    entered.resolve();
    await release.promise;
    await upsert(input);
  });
  return { entered: entered.promise, release: release.resolve, mutation };
}

function state(name: string): DurableObjectState {
  const database = new DatabaseSync(':memory:');
  databases.push(database);
  let alarmAt: number | null = null;
  const storage = {
    sql: {
      exec(query: string, ...bindings: SQLInputValue[]) {
        let rows: Record<string, unknown>[] = [];
        if (bindings.length || query.trimStart().startsWith('SELECT')) rows = database.prepare(query).all(...bindings);
        else database.exec(query);
        return { toArray: () => rows, [Symbol.iterator]: () => rows[Symbol.iterator]() };
      },
    },
    transactionSync<Value>(operation: () => Value): Value {
      database.exec('BEGIN');
      try {
        const result = operation();
        database.exec('COMMIT');
        return result;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },
    getAlarm: async () => alarmAt,
    setAlarm: async (time: number) => { alarmAt = time; },
    deleteAlarm: async () => { alarmAt = null; },
  };
  return { storage, id: identity(name), waitUntil: () => undefined } as unknown as DurableObjectState;
}

const id = '8ca6f7fc-fae0-4469-baf8-59b8fe076d60';
const subject = '123456789012345678';
const accountKey = `discord:${subject}`;
const poll = {
  id: '843284cd-3b5a-4454-9d23-56638c8b05c1', question: 'Which theme?', type: 'single' as const,
  options: [
    { id: '5c177a1f-d03d-4398-860c-923803fcb4de', label: 'Moon' },
    { id: '2d99a8dd-6b77-4d6c-8ddf-8e3e0646ba25', label: 'Sun' },
  ],
};
const removeCommand = deleteNotificationCommandCodec.encode({ expectedContentRevision: 1 });
const account = accountRequestCodec.encode({ accountKey });
const lookup = referenceLookupCodec.encode({ id });

function setup(audience: 'global' | 'personal' = 'global', content: Partial<NotificationContent> = {}) {
  const environment = {} as NotificationActorEnvironment;
  const ownerState = state(id);
  const inboxState = state(accountKey);
  const feed = new SharedFeedActor(state('site'), environment);
  const inbox = new InboxActor(inboxState, environment);
  Object.assign(environment, {
    SharedFeedActor: { getByName: () => feed },
    InboxActor: { get: () => inbox, idFromName: identity, idFromString: identity },
    NotificationActor: { idFromName: identity },
  });
  const owner = new NotificationActor(ownerState, environment);
  const create = createNotificationCommandCodec.encode({
    notificationId: id, title: 'Site update', body: 'Private author text', polls: [poll], closesAt: Date.now() + 3_600_000,
    ...content,
    audience: audience === 'global' ? { type: 'global' } : { type: 'personal', recipientDiscordId: subject },
  });
  const mutate = {
    create: () => owner.create(create),
    edit: () => owner.edit(editNotificationCommandCodec.encode({ ...create.data, title: 'Updated title', expectedContentRevision: 1 })),
    delete: () => owner.remove(removeCommand),
  };
  async function fireAlarm() {
    await ownerState.storage.deleteAlarm();
    await new NotificationActor(ownerState, environment).alarm();
  }
  return { owner, ownerState, environment, feed, inbox, inboxState, create, mutate, fireAlarm };
}

function connect(actor: NotificationActor | InboxActor) {
  const attachment = connectionAttachmentCodec.encode({ accountKey, expiresAt: Date.now() + 3_600_000 });
  const socket = {
    send: vi.fn(),
    close: vi.fn(),
    deserializeAttachment: () => attachment,
  };
  actor.sockets.connections.set(accountKey, socket as unknown as WebSocket);
  return socket;
}

describe('notification deletion', () => {
  it('keeps malformed caller commands separate from internal Actor failures', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { owner, create } = setup();
    expect(notificationErrorCodec.decode(await owner.create({ schemaVersion: 999, data: {} })).data.code).toBe('INVALID_REQUEST');
    await owner.create(create);
    expect(notificationErrorCodec.decode(await owner.details({})).data.code).toBe('INVALID_REQUEST');
    expect(notificationErrorCodec.decode(await owner.vote(account, {})).data.code).toBe('INVALID_REQUEST');
    expect(errors).not.toHaveBeenCalled();
  });

  it.each(['storage', 'rpc'] as const)('records original decoder issues from %s before propagating the Actor failure', async (failure) => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { owner, ownerState, inbox, create } = setup();
    await owner.create(create);
    if (failure === 'storage') {
      ownerState.storage.sql.exec('UPDATE notification_owner SET document = ?', JSON.stringify({ schemaVersion: 999, data: {} }));
    } else {
      // RPC data is unknown at the receiver, including malformed producer replies.
      vi.spyOn(inbox, 'readStage').mockResolvedValueOnce({ schemaVersion: 999, data: 0 } as never);
    }
    await expect(owner.details(account)).rejects.toBeInstanceOf(z.ZodError);
    expect(JSON.parse(String(errors.mock.calls[0]![0]))).toMatchObject({
      event: 'notification_failure', surface: 'actor', operation: 'details', notificationId: id, actorId: id,
      exception: { name: 'ZodError', properties: { issues: expect.any(Array) } },
    });
  });

  it.each(['global', 'personal'] as const)('removes a %s notice, prevents reuse and survives owner reconstruction', async (audience) => {
    const { owner, ownerState, environment, feed, inbox, create } = setup(audience);
    const published = adminNotificationCodec.decode(await owner.create(create)).data;
    await owner.vote(account, voteNotificationCommandCodec.encode({ contentRevision: 1, pollId: poll.id, selectedOptionIds: [poll.options[0].id] }));
    expect(participatedPollsCodec.decode(await owner.participation(account)).data).toBe(1);

    expect(deleteNotificationResultCodec.decode(await owner.remove(removeCommand)).data).toEqual({ id });
    expect(adminNotificationListCodec.decode(await feed.adminList(0)).data.items).toEqual([]);
    expect(referenceExistsCodec.decode(await feed.contains(lookup)).data).toBe(false);
    expect(referenceExistsCodec.decode(await inbox.contains(lookup)).data).toBe(false);

    const restored = new NotificationActor(ownerState, environment);
    for (const result of [
      await restored.adminGet(), await restored.details(account), await restored.participation(account),
      await restored.vote(account, voteNotificationCommandCodec.encode({ contentRevision: 1, pollId: poll.id, selectedOptionIds: [poll.options[1].id] })),
      await restored.edit(editNotificationCommandCodec.encode({ ...published, title: 'Recreated', expectedContentRevision: 1 })),
      await restored.create(create),
    ]) expect(notificationErrorCodec.decode(result).data.code).toBe('NOT_FOUND');
    expect(deleteNotificationResultCodec.decode(await restored.remove(removeCommand)).data).toEqual({ id });
  });

  it('rejects a stale delete without removing a later edit', async () => {
    const { owner, ownerState, feed, create } = setup();
    const published = adminNotificationCodec.decode(await owner.create(create)).data;
    await owner.edit(editNotificationCommandCodec.encode({ ...published, title: 'Corrected title', expectedContentRevision: 1 }));
    const scheduledCutoff = await ownerState.storage.getAlarm();
    expect(notificationErrorCodec.decode(await owner.remove(removeCommand)).data.code).toBe('CONTENT_REVISION_CONFLICT');
    expect(await ownerState.storage.getAlarm()).toBe(scheduledCutoff);
    expect(adminNotificationCodec.decode(await owner.adminGet()).data).toMatchObject({ title: 'Corrected title', contentRevision: 2 });
    expect(adminNotificationListCodec.decode(await feed.adminList(0)).data.items.map((notice) => notice.id)).toEqual([id]);
    await owner.alarm();
    expect(await ownerState.storage.getAlarm()).toBe(create.data.closesAt);
  });

  it.each(['create', 'edit', 'delete'] as const)('does not postpone an imminent cutoff while preparing a %s', async (operation) => {
    const closesAt = Date.now() + 10_000;
    const { ownerState, mutate } = setup('global', { closesAt });
    if (operation !== 'create') await mutate.create();
    const entered = deferred();
    const release = deferred();
    const setAlarm = ownerState.storage.setAlarm.bind(ownerState.storage);
    vi.spyOn(ownerState.storage, 'setAlarm').mockImplementationOnce(async (time) => {
      await setAlarm(time);
      entered.resolve();
      await release.promise;
    });
    const mutation = mutate[operation]();
    await entered.promise;
    expect(await ownerState.storage.getAlarm()).toBe(closesAt);
    release.resolve();
    await mutation;
  });

  it.each(['create', 'edit', 'delete'] as const)('does not commit a %s when durable recovery cannot be scheduled', async (operation) => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { owner, ownerState, feed, mutate } = setup();
    const published = operation === 'create' ? null : adminNotificationCodec.decode(await mutate.create()).data;
    vi.spyOn(ownerState.storage, 'setAlarm').mockRejectedValueOnce(new Error('Alarm storage unavailable'));
    await expect(mutate[operation]()).rejects.toThrow('Alarm storage unavailable');
    expect(JSON.parse(String(errors.mock.calls[0]![0]))).toMatchObject({
      surface: 'actor', operation: operation === 'delete' ? 'remove' : operation,
      notificationId: id, exception: { message: 'Alarm storage unavailable' },
    });
    if (published) {
      expect(adminNotificationCodec.decode(await owner.adminGet()).data).toEqual(published);
      expect(await ownerState.storage.getAlarm()).toBe(published.closesAt);
    } else {
      expect(notificationErrorCodec.decode(await owner.adminGet()).data.code).toBe('NOT_FOUND');
      expect(adminNotificationListCodec.decode(await feed.adminList(0)).data.items).toEqual([]);
    }
  });

  it.each(['feed', 'inbox'] as const)('repairs a failed %s removal after reconstruction without a client retry', async (failure) => {
    const { owner, ownerState, feed, inbox, create, fireAlarm } = setup('personal');
    const recoveries = captureRecoveries();
    await owner.create(create);
    const removal = vi.spyOn(failure === 'feed' ? feed : inbox, 'remove');
    removal.mockRejectedValueOnce(new Error('Temporary discovery failure'));
    expect(notificationErrorCodec.decode(await owner.remove(removeCommand)).data.code).toBe('DISCOVERY_UPDATE_FAILED');
    expect(notificationErrorCodec.decode(await owner.adminGet()).data.code).toBe('NOT_FOUND');
    expect(await ownerState.storage.getAlarm()).toBeGreaterThan(Date.now());
    expect(await ownerState.storage.getAlarm()).toBeLessThan(create.data.closesAt!);
    // A second downstream failure must schedule another wakeup instead of
    // exhausting the platform's bounded exception retries.
    removal.mockRejectedValueOnce(new Error('Discovery is still unavailable'));
    await fireAlarm();
    expect(await ownerState.storage.getAlarm()).toBeGreaterThan(Date.now());
    await fireAlarm();
    expect(adminNotificationListCodec.decode(await feed.adminList(0)).data.items).toEqual([]);
    expect(referenceExistsCodec.decode(await inbox.contains(lookup)).data).toBe(false);
    expect(await ownerState.storage.getAlarm()).toBeNull();
    expect(recoveries()).toEqual(['Temporary discovery failure', 'Discovery is still unavailable'].map(message => ({
      event: 'notification_failure', surface: 'actor', operation: 'remove_discovery',
      outcome: 'rescheduled', notificationId: create.data.notificationId, errorType: 'Error',
      exception: { name: 'Error', message, stack: expect.any(String) },
    })));
  });

  it.each([
    [2, 'warn', 'retrying', false],
    [6, 'error', 'failed', true],
  ] as const)('records a failed deadline Alarm on retry %i with its phase and attempt', async (retryCount, level, outcome, finalAttempt) => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { owner, ownerState, feed, create, environment } = setup();
    await owner.create(create);
    vi.spyOn(feed, 'changed').mockRejectedValueOnce(new Error('Feed signal unavailable'));
    const alarm = new NotificationActor(ownerState, environment).alarm({ isRetry: true, retryCount, scheduledTime: Date.now() });
    await expect(alarm).rejects.toThrow('Feed signal unavailable');
    const records = (level === 'warn' ? warnings : errors).mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    expect(records).toEqual([expect.objectContaining({
      event: 'notification_failure', surface: 'actor', operation: 'alarm_deadline_signal', outcome,
      notificationId: id, actorId: id, alarm: { retryCount, finalAttempt },
      exception: expect.objectContaining({ message: 'Feed signal unavailable' }),
    })]);
    expect((level === 'warn' ? errors : warnings)).not.toHaveBeenCalled();
  });

  it('records a failed local deadline notification as the deadline signal phase', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { owner, ownerState, create, environment } = setup();
    await owner.create(create);
    const actor = new NotificationActor(ownerState, environment);
    vi.spyOn(actor, 'changed').mockImplementationOnce(() => { throw new Error('Socket layer unavailable'); });
    await expect(actor.alarm()).rejects.toThrow('Socket layer unavailable');
    expect(JSON.parse(String(errors.mock.calls[0]![0]))).toMatchObject({ operation: 'alarm_deadline_signal' });
  });

  it('keeps the discovery failure when its Alarm recovery cannot be rescheduled', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { owner, ownerState, feed, create, environment } = setup();
    await owner.create(create);
    vi.spyOn(feed, 'upsert').mockRejectedValueOnce(new Error('Discovery is unavailable'));
    const setAlarm = ownerState.storage.setAlarm.bind(ownerState.storage);
    vi.spyOn(ownerState.storage, 'setAlarm')
      .mockImplementationOnce(setAlarm)
      .mockRejectedValueOnce(new Error('Alarm storage unavailable'));
    await expect(new NotificationActor(ownerState, environment).alarm()).rejects.toBeInstanceOf(AggregateError);
    const [record] = errors.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    expect(record).toMatchObject({
      operation: 'alarm_discovery_recovery', outcome: 'failed', alarm: { retryCount: null, finalAttempt: null },
      exception: {
        name: 'AggregateError',
        properties: { errors: [
          expect.objectContaining({ message: 'Discovery is unavailable' }),
          expect.objectContaining({ message: 'Alarm storage unavailable' }),
        ] },
      },
    });
  });

  it('keeps a live poll deadline when its alarm arrives before the current cutoff', async () => {
    const { owner, ownerState, create, fireAlarm } = setup();
    await owner.create(create);
    await fireAlarm();
    expect(await ownerState.storage.getAlarm()).toBe(create.data.closesAt);
    expect(adminNotificationCodec.decode(await owner.adminGet()).data.closesAt).toBe(create.data.closesAt);
  });

  it.each(['create', 'edit'] as const)('repairs a committed ordinary-notice %s after the administrator leaves', async (operation) => {
    const { ownerState, feed, create, mutate, fireAlarm } = setup('global', { polls: [], closesAt: null });
    const recoveries = captureRecoveries();
    if (operation === 'edit') await mutate.create();
    vi.spyOn(feed, 'upsert').mockRejectedValueOnce(new Error('Discovery is unavailable'));
    const result = await mutate[operation]();
    expect(notificationErrorCodec.decode(result).data.code).toBe('DISCOVERY_UPDATE_FAILED');
    expect(await ownerState.storage.getAlarm()).toBeGreaterThan(Date.now());
    await fireAlarm();
    expect(adminNotificationListCodec.decode(await feed.adminList(0)).data.items).toEqual([
      { id, title: operation === 'create' ? create.data.title : 'Updated title', audience: 'global' },
    ]);
    expect(await ownerState.storage.getAlarm()).toBeNull();
    expect(recoveries().map(record => record.operation)).toEqual([`${operation}_discovery`]);
  });

  it('preserves deletion recovery when an older publication completes later', async () => {
    const { owner, ownerState, feed, create, fireAlarm } = setup();
    const recoveries = captureRecoveries();
    const delayed = delayNextUpsert(feed);
    const publication = owner.create(create);
    await delayed.entered;
    vi.spyOn(feed, 'remove').mockRejectedValueOnce(new Error('Discovery is unavailable'));
    expect(notificationErrorCodec.decode(await owner.remove(removeCommand)).data.code).toBe('DISCOVERY_UPDATE_FAILED');
    delayed.release();
    expect(notificationErrorCodec.decode(await publication).data.code).toBe('NOT_FOUND');
    expect(await ownerState.storage.getAlarm()).toBeGreaterThan(Date.now());
    await fireAlarm();
    expect(adminNotificationListCodec.decode(await feed.adminList(0)).data.items).toEqual([]);
    expect(await ownerState.storage.getAlarm()).toBeNull();
    expect(recoveries().map(record => record.operation)).toEqual(['remove_discovery']);
  });

  it('preserves recovery for a newer failed edit when an older edit finishes', async () => {
    const { owner, ownerState, feed, create, fireAlarm } = setup('global', { polls: [], closesAt: null });
    const recoveries = captureRecoveries();
    await owner.create(create);
    const delayed = delayNextUpsert(feed);
    delayed.mutation.mockRejectedValueOnce(new Error('Discovery is unavailable'));
    const earlier = owner.edit(editNotificationCommandCodec.encode({ ...create.data, title: 'Earlier edit', expectedContentRevision: 1 }));
    await delayed.entered;
    const later = await owner.edit(editNotificationCommandCodec.encode({ ...create.data, title: 'Latest edit', expectedContentRevision: 2 }));
    expect(notificationErrorCodec.decode(later).data.code).toBe('DISCOVERY_UPDATE_FAILED');
    delayed.release();
    await earlier;
    expect(await ownerState.storage.getAlarm()).toBeGreaterThan(Date.now());
    await fireAlarm();
    expect(adminNotificationListCodec.decode(await feed.adminList(0)).data.items[0]?.title).toBe('Latest edit');
    expect(await ownerState.storage.getAlarm()).toBeNull();
    expect(recoveries().map(record => record.operation)).toEqual(['edit_discovery']);
  });

  it('does not let a delayed pre-delete publication recreate discovery', async () => {
    const { owner, feed, inbox, create } = setup('personal');
    const published = adminNotificationCodec.decode(await owner.create(create)).data;
    const metadata = notificationDiscoveryMetadataCodec.encode({
      id, title: published.title, audience: 'personal', publishedAt: published.publishedAt,
      closesAt: published.closesAt, pollCount: published.polls.length, contentRevision: published.contentRevision,
    });
    await owner.remove(removeCommand);
    await feed.upsert(metadata);
    await inbox.upsert(metadata);
    expect(adminNotificationListCodec.decode(await feed.adminList(0)).data.items).toEqual([]);
    expect(referenceExistsCodec.decode(await inbox.contains(lookup)).data).toBe(false);
  });
});

async function accountState(inbox: InboxActor) {
  const { reads, dismissals } = inboxListViewCodec.decode(await inbox.listView(discoveryQueryCodec.encode({
    now: Date.now(), offset: 0, limit: 1,
  }))).data;
  return { reads, dismissals };
}

describe('notification dismissal', () => {
  it('authorizes dismissals, rejects open polls and acknowledges closed results before hiding', async () => {
    const { owner, inbox, create } = setup('personal', { closesAt: Date.now() + 60_000 });
    await owner.create(create);
    expect(notificationErrorCodec.decode(await owner.dismiss(accountRequestCodec.encode({ accountKey: 'another-account' }))).data.code).toBe('FORBIDDEN');
    expect(notificationErrorCodec.decode(await owner.dismiss(account)).data.code).toBe('POLL_OPEN');
    expect(await accountState(inbox)).toEqual({ reads: [], dismissals: [] });

    vi.spyOn(Date, 'now').mockReturnValue(create.data.closesAt! + 1);
    expect(dismissNotificationResultCodec.decode(await owner.dismiss(account)).data).toEqual({ id, dismissed: true });
    await inbox.clearDismissed(id);
    expect(await accountState(inbox)).toEqual({ reads: [{ notificationId: id, stage: 2 }], dismissals: [] });
  });

  it('saves the acknowledgement and dismissal together, signals once and retries safely', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { owner, inbox, inboxState, create } = setup('global', { polls: [], closesAt: null });
    await owner.create(create);
    const socket = connect(inbox);
    inboxState.storage.sql.exec(`CREATE TEMP TRIGGER reject_notification_dismissal
      BEFORE INSERT ON notification_dismissals BEGIN
        SELECT RAISE(ABORT, 'Dismissal storage unavailable');
      END`);
    await expect(owner.dismiss(account)).rejects.toThrow('Dismissal storage unavailable');
    expect(JSON.parse(String(errors.mock.calls[0]![0]))).toMatchObject({
      surface: 'actor', operation: 'dismiss', notificationId: id,
      exception: { message: 'Dismissal storage unavailable' },
    });
    expect(await accountState(inbox)).toEqual({ reads: [], dismissals: [] });
    expect(socket.send).not.toHaveBeenCalled();

    inboxState.storage.sql.exec('DROP TRIGGER reject_notification_dismissal');
    await owner.dismiss(account);
    expect(socket.send).toHaveBeenCalledExactlyOnceWith(notificationChangedSignalCodec.encodeJson({ type: 'changed' }));
    await owner.dismiss(account);
    expect(await accountState(inbox)).toEqual({ reads: [{ notificationId: id, stage: 1 }], dismissals: [id] });
  });
});

describe('ballot signals', () => {
  afterEach(() => vi.useRealTimers());

  it('signals detail viewers at once, then coalesces a burst into one trailing signal', async () => {
    vi.useFakeTimers();
    const { owner, create } = setup();
    await owner.create(create);
    const socket = connect(owner);
    const vote = (optionId: string) => owner.vote(account, voteNotificationCommandCodec.encode({
      contentRevision: 1, pollId: poll.id, selectedOptionIds: [optionId],
    }));
    await vote(poll.options[0].id);
    expect(socket.send).toHaveBeenCalledExactlyOnceWith(notificationChangedSignalCodec.encodeJson({ type: 'changed' }));
    for (const option of [...poll.options, ...poll.options]) await vote(option.id);
    expect(socket.send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(socket.send).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(socket.send).toHaveBeenCalledTimes(2);
    await vote(poll.options[1].id);
    expect(socket.send).toHaveBeenCalledTimes(3);
  });

  it('invalidates a deleted personal poll without expiring a valid viewer after a vote burst', async () => {
    vi.useFakeTimers();
    const { owner, create } = setup('personal');
    await owner.create(create);
    const socket = connect(owner);
    for (const option of poll.options) {
      await owner.vote(account, voteNotificationCommandCodec.encode({
        contentRevision: 1, pollId: poll.id, selectedOptionIds: [option.id],
      }));
    }
    socket.send.mockClear();

    await owner.remove(removeCommand);
    expect(socket.send).toHaveBeenCalledExactlyOnceWith(notificationChangedSignalCodec.encodeJson({ type: 'changed' }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(socket.close).not.toHaveBeenCalled();
    expect(socket.send).toHaveBeenCalledTimes(1);
  });
});
