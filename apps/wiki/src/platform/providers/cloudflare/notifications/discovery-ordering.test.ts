import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { expect, it, vi } from 'vitest';
import { adminNotificationListCodec } from '@daoyuan/notifications/contracts';
import {
  discoveryPageCodec,
  discoveryQueryCodec,
  feedDiscoveryQueryCodec,
  notificationDiscoveryMetadataCodec,
  acknowledgeCodec,
  inboxListViewCodec,
  inboxReadStateCodec,
  unreadCountCodec,
  unreadCountQueryCodec,
  type NotificationDiscoveryMetadata,
} from '@/modules/notifications/server/contracts';
import { SharedFeedActor, InboxActor } from './discovery-actors';

// Exercises the real discovery SQL against node:sqlite; the socket transport is mocked away.
vi.mock('./socket-actor', () => ({
  NotificationSocketActor: class {
    constructor(protected ctx: DurableObjectState, protected env: CloudflareEnv) {}
    changed() {}
    protected notifyConnections() {}
  },
}));

function state(database: DatabaseSync): DurableObjectState {
  const storage = {
    sql: {
      exec(query: string, ...bindings: SQLInputValue[]) {
        let rows: Record<string, unknown>[] = [];
        if (bindings.length || query.trimStart().startsWith('SELECT')) rows = database.prepare(query).all(...bindings);
        else database.exec(query);
        return { toArray: () => rows, [Symbol.iterator]: () => rows[Symbol.iterator]() };
      },
    },
  };
  return { storage } as unknown as DurableObjectState;
}

function reference(id: string, fields: Pick<NotificationDiscoveryMetadata, 'publishedAt' | 'closesAt' | 'pollCount'>): unknown {
  return notificationDiscoveryMetadataCodec.encode({
    id, title: `Notice ${id}`, audience: 'global', contentRevision: 1, ...fields,
  });
}

const openVote = '8ca6f7fc-fae0-4469-baf8-59b8fe076d60';
const freshNotice = '39622c62-86da-4c2e-841a-094969c37b9d';
const resultReminder = '247847c9-8b94-4015-bae7-d956022c7b21';
const secondOpenVote = '5c177a1f-d03d-4398-860c-923803fcb4de';
const tiedOpenVote = '5C177a1f-d03d-4398-860c-923803fcb4de';

it('orders consumer pages by read state while retaining admin reminder order', async () => {
  using database = new DatabaseSync(':memory:');
  const feed = new SharedFeedActor(state(database), {} as CloudflareEnv);
  const now = Date.now();
  const cutoff = now + 60_000;
  // Scrambled insertion and equal publication times exercise the SQL ordering before LIMIT.
  await feed.upsert(reference(resultReminder, { publishedAt: 5_000, closesAt: now - 1_000, pollCount: 2 }));
  await feed.upsert(reference(tiedOpenVote, { publishedAt: 2_000, closesAt: cutoff + 60_000, pollCount: 1 }));
  await feed.upsert(reference(openVote, { publishedAt: 1_000, closesAt: cutoff + 60_000, pollCount: 1 }));
  await feed.upsert(reference(freshNotice, { publishedAt: now - 500, closesAt: null, pollCount: 0 }));
  await feed.upsert(reference(secondOpenVote, { publishedAt: 2_000, closesAt: cutoff, pollCount: 1 }));

  const reads: { notificationId: string; stage: 1 | 2 }[] = [
    { notificationId: freshNotice, stage: 1 }, { notificationId: resultReminder, stage: 1 },
    { notificationId: secondOpenVote, stage: 1 },
  ];
  async function page(at: number, offset: number, limit = 2) {
    const result = discoveryPageCodec.decode(await feed.discovery(feedDiscoveryQueryCodec.encode({ now: at, offset, limit, reads }))).data;
    return result.items.map((item) => item.id);
  }
  expect(await page(now, 0, 5)).toEqual([tiedOpenVote, secondOpenVote, openVote, resultReminder, freshNotice]);
  expect(adminNotificationListCodec.decode(await feed.adminList(0)).data.items.map((item) => item.id))
    .toEqual([freshNotice, resultReminder, tiedOpenVote, secondOpenVote, openVote]);
  // The offset proves the groups are ordered in SQL before LIMIT.
  expect(await page(now, 2)).toEqual([openVote, resultReminder]);
  reads[1].stage = 2;
  expect(await page(cutoff, 0, 5)).toEqual([tiedOpenVote, openVote, secondOpenVote, freshNotice, resultReminder]);
});

it('ranks personal reminders by their local read stages before pagination', async () => {
  using database = new DatabaseSync(':memory:');
  const inbox = new InboxActor(state(database), {} as CloudflareEnv);
  await inbox.upsert(notificationDiscoveryMetadataCodec.encode({
    id: freshNotice, title: 'Read notice', audience: 'personal', contentRevision: 1,
    publishedAt: 9_000, closesAt: null, pollCount: 0,
  }));
  await inbox.upsert(notificationDiscoveryMetadataCodec.encode({
    id: openVote, title: 'Unread notice', audience: 'personal', contentRevision: 1,
    publishedAt: 1_000, closesAt: null, pollCount: 0,
  }));
  await inbox.acknowledge(acknowledgeCodec.encode({ notificationId: freshNotice, stage: 1 }));
  const query = discoveryQueryCodec.encode({
    now: 10_000, offset: 0, limit: 1,
  });
  const result = inboxListViewCodec.decode(await inbox.listView(query)).data;
  expect(result.items.map((item) => item.id)).toEqual([openVote]);
  expect(result.reads).toEqual([{ notificationId: freshNotice, stage: 1 }]);

  await inbox.upsert(notificationDiscoveryMetadataCodec.encode({
    id: resultReminder, title: 'Result reminder', audience: 'personal', contentRevision: 1,
    publishedAt: 500, closesAt: 8_000, pollCount: 1,
  }));
  await inbox.acknowledge(acknowledgeCodec.encode({ notificationId: resultReminder, stage: 1 }));
  expect(inboxListViewCodec.decode(await inbox.listView(query)).data.items.map((item) => item.id)).toEqual([resultReminder]);
  await inbox.acknowledge(acknowledgeCodec.encode({ notificationId: resultReminder, stage: 2 }));
  expect(inboxListViewCodec.decode(await inbox.listView(query)).data.items.map((item) => item.id)).toEqual([openVote]);
});

const environment = {} as CloudflareEnv;
const query = discoveryQueryCodec.encode({ now: 10_000, offset: 0, limit: 10 });
async function listView(inbox: InboxActor) {
  return inboxListViewCodec.decode(await inbox.listView(query)).data;
}

it('persists account dismissals across wakeups and restores without changing read stages', async () => {
  using database = new DatabaseSync(':memory:');
  using otherDatabase = new DatabaseSync(':memory:');
  // A previously initialized inbox gains the new table on its next wakeup.
  database.exec('CREATE TABLE notification_reads (notification_id TEXT PRIMARY KEY, stage INTEGER NOT NULL)');
  const actorState = state(database);
  const inbox = new InboxActor(actorState, environment);
  const otherInbox = new InboxActor(state(otherDatabase), environment);
  await inbox.acknowledge(acknowledgeCodec.encode({ notificationId: openVote, stage: 2 }));
  await inbox.setDismissed(openVote, true);
  await inbox.setDismissed(openVote, true);

  const restored = new InboxActor(actorState, environment);
  expect(await listView(restored)).toMatchObject({
    dismissals: [openVote],
    reads: [{ notificationId: openVote, stage: 2 }],
  });
  expect((await listView(otherInbox)).dismissals).toEqual([]);

  await restored.setDismissed(openVote, false);
  await restored.setDismissed(openVote, false);
  expect(await listView(new InboxActor(actorState, environment))).toMatchObject({
    dismissals: [],
    reads: [{ notificationId: openVote, stage: 2 }],
  });
});

it.each(['global', 'personal'] as const)('excludes dismissed %s notices from unread counts and ignores orphan dismissals', async (audience) => {
  using inboxDatabase = new DatabaseSync(':memory:');
  using feedDatabase = new DatabaseSync(':memory:');
  const inbox = new InboxActor(state(inboxDatabase), environment);
  const actor = audience === 'global' ? new SharedFeedActor(state(feedDatabase), environment) : inbox;
  for (const id of [openVote, freshNotice]) {
    await actor.upsert(notificationDiscoveryMetadataCodec.encode({
      id, title: 'Site update', audience, publishedAt: 1_000, closesAt: null,
      pollCount: 0, contentRevision: 1,
    }));
  }
  async function count() {
    const { reads, dismissals } = inboxReadStateCodec.decode(await inbox.readState()).data;
    return unreadCountCodec.decode(await actor.unreadCount(unreadCountQueryCodec.encode({
      now: 10_000, reads, dismissedIds: dismissals,
    }))).data;
  }

  // Calls from an older reader omit the additive dismissals query field.
  expect(unreadCountCodec.decode(await actor.unreadCount(unreadCountQueryCodec.encode({ now: 10_000, reads: [] }))).data).toBe(2);
  await inbox.setDismissed(openVote, true);
  expect(await count()).toBe(1);
  await inbox.setDismissed(openVote, false);
  expect(await count()).toBe(2);

  await inbox.setDismissed(resultReminder, true);
  expect(await count()).toBe(2);
});
