import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  adminNotificationCodec,
  adminNotificationListCodec,
  createNotificationCommandCodec,
  deleteNotificationCommandCodec,
  deleteNotificationResultCodec,
  dismissNotificationResultCodec,
  editNotificationCommandCodec,
  notificationErrorCodec,
  voteNotificationCommandCodec,
  type NotificationContent,
} from '@daoyuan/notifications/contracts';
import {
  accountRequestCodec,
  inboxReadStateCodec,
  notificationDiscoveryMetadataCodec,
  participatedPollsCodec,
  referenceExistsCodec,
  referenceLookupCodec,
} from '@/modules/notifications/server/contracts';
import { SharedFeedActor, InboxActor } from './discovery-actors';
import { NotificationActor } from './notification-actor';

// These tests exercise the actual SQL, owner and discovery methods. Socket
// transport is a separate boundary and does not need a workerd process here.
vi.mock('./socket-actor', () => ({
  NotificationSocketActor: class {
    constructor(protected ctx: DurableObjectState, protected env: CloudflareEnv) {}
    changed() {}
    protected notifyConnections() {}
  },
}));

const databases: DatabaseSync[] = [];
afterEach(() => {
  for (const database of databases.splice(0)) database.close();
  vi.restoreAllMocks();
});

function identity(name: string) {
  return { toString: () => name, equals: (other: { toString(): string }) => other.toString() === name };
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
  const environment = {} as CloudflareEnv;
  const ownerState = state(id);
  const feed = new SharedFeedActor(state('site'), environment);
  const inbox = new InboxActor(state(accountKey), environment);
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
  return { owner, ownerState, environment, feed, inbox, create, mutate, fireAlarm };
}

describe('notification deletion', () => {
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
    const { owner, ownerState, feed, mutate } = setup();
    const published = operation === 'create' ? null : adminNotificationCodec.decode(await mutate.create()).data;
    vi.spyOn(ownerState.storage, 'setAlarm').mockRejectedValueOnce(new Error('Alarm storage unavailable'));
    await expect(mutate[operation]()).rejects.toThrow('Alarm storage unavailable');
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
  });

  it('preserves deletion recovery when an older publication completes later', async () => {
    const { owner, ownerState, feed, create, fireAlarm } = setup();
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
  });

  it('preserves recovery for a newer failed edit when an older edit finishes', async () => {
    const { owner, ownerState, feed, create, fireAlarm } = setup('global', { polls: [], closesAt: null });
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

describe('notification dismissal', () => {
  it('authorizes dismissals, rejects open polls and acknowledges closed results before hiding', async () => {
    const { owner, inbox, create } = setup('personal', { closesAt: Date.now() + 60_000 });
    await owner.create(create);
    expect(notificationErrorCodec.decode(await owner.dismiss(accountRequestCodec.encode({ accountKey: 'another-account' }))).data.code).toBe('FORBIDDEN');
    expect(notificationErrorCodec.decode(await owner.dismiss(account)).data.code).toBe('POLL_OPEN');
    expect(inboxReadStateCodec.decode(await inbox.readState()).data).toEqual({ reads: [], dismissals: [] });

    vi.spyOn(Date, 'now').mockReturnValue(create.data.closesAt! + 1);
    expect(dismissNotificationResultCodec.decode(await owner.dismiss(account)).data).toEqual({ id, dismissed: true });
    await inbox.setDismissed(id, false);
    expect(inboxReadStateCodec.decode(await inbox.readState()).data).toEqual({
      reads: [{ notificationId: id, stage: 2 }], dismissals: [],
    });
  });

  it('keeps a saved acknowledgement when a later dismissal fails, and retries safely', async () => {
    const { owner, inbox, create } = setup('global', { polls: [], closesAt: null });
    await owner.create(create);
    vi.spyOn(inbox, 'acknowledge').mockRejectedValueOnce(new Error('Read unavailable'));
    await expect(owner.dismiss(account)).rejects.toThrow('Read unavailable');
    expect(inboxReadStateCodec.decode(await inbox.readState()).data).toEqual({ reads: [], dismissals: [] });

    vi.spyOn(inbox, 'setDismissed').mockRejectedValueOnce(new Error('Dismiss unavailable'));
    await expect(owner.dismiss(account)).rejects.toThrow('Dismiss unavailable');
    expect(inboxReadStateCodec.decode(await inbox.readState()).data).toEqual({
      reads: [{ notificationId: id, stage: 1 }], dismissals: [],
    });
    await owner.dismiss(account);
    expect(inboxReadStateCodec.decode(await inbox.readState()).data).toEqual({
      reads: [{ notificationId: id, stage: 1 }], dismissals: [id],
    });
  });
});
