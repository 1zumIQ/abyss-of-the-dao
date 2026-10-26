import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import {
  notificationDetailsCodec,
  dismissNotificationCommandCodec,
  dismissNotificationResultCodec,
  notificationErrorCodec,
  notificationListCodec,
  notificationUnreadCountCodec,
  voteNotificationCommandCodec,
} from '@daoyuan/notifications/contracts';
import { compareNotificationReminders, createNotificationDetails, createNotificationDiscoveryMetadata, getNotificationStage } from './rules';
import {
  accountRequestCodec,
  discoveryPageCodec,
  discoveryQueryCodec,
  feedDiscoveryQueryCodec,
  inboxListViewCodec,
  referenceExistsCodec,
  referenceLookupCodec,
  participatedPollsCodec,
  unreadCountCodec,
  unreadTargetsCodec,
  type NotificationLastReadStage,
  type NotificationBindings,
  type NotificationRpc,
  type StoredNotification,
} from './contracts';
import { testNotificationFailures } from '../../testing/failure-recorder';
import { createNotificationConsumer } from './consumer';

const bindingLoader = vi.fn();
const {
  dismissNotification, getNotification, getNotifications, getNotificationUnreadCount, readNotification, voteNotification,
} = createNotificationConsumer({ readBindings: () => bindingLoader(), failures: testNotificationFailures });

const origin = 'http://127.0.0.1:3000';
const environment = {
  DAOYUAN_ENVIRONMENT: 'development',
  DAOYUAN_AUTH_ORIGIN: origin,
  DAOYUAN_AUTH_SESSION_SECRET: Buffer.alloc(32, 3).toString('base64'),
};
const subject = '123456789012345678';
const accountKey = 'opaque-inbox-routing-identity';
const globalNotice: StoredNotification = {
  id: 'a3a7d3a7-84ee-4e5d-b4eb-2c95df84ecbe',
  title: 'Global announcement', body: 'Shared content', polls: [], closesAt: null,
  publishedAt: 1_000, contentRevision: 1, audience: { type: 'global' },
};
const personalNotice: StoredNotification = {
  ...globalNotice, id: '4599adfe-84af-4400-9256-24e338a12fce',
  title: 'Private announcement', publishedAt: 2_000,
  audience: { type: 'personal', recipientAccountKey: accountKey },
};
const poll: StoredNotification['polls'][number] = {
  id: '843284cd-3b5a-4454-9d23-56638c8b05c1', question: 'Which theme?', type: 'single',
  options: [
    { id: '5c177a1f-d03d-4398-860c-923803fcb4de', label: 'Moon' },
    { id: '2d99a8dd-6b77-4d6c-8ddf-8e3e0646ba25', label: 'Sun' },
  ],
};
const voteCommand = voteNotificationCommandCodec.encode({
  pollId: poll.id,
  selectedOptionIds: [poll.options[0].id],
  contentRevision: globalNotice.contentRevision,
});

function noticeId(index: number): string {
  return `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
}

function actor(notice: StoredNotification, participatedPolls = 0): NotificationRpc {
  return {
    async details() { return notificationDetailsCodec.encode(createNotificationDetails(notice, [], accountKey, 0, Date.now())); },
    async participation(input) { accountRequestCodec.decode(input); return participatedPollsCodec.encode(participatedPolls); },
    async vote() { return notificationErrorCodec.encode({ code: 'CONTENT_REVISION_CONFLICT' }); },
    async acknowledge() { return notificationDetailsCodec.encode(createNotificationDetails(notice, [], accountKey, 1, Date.now())); },
    async dismiss() { return dismissNotificationResultCodec.encode({ id: notice.id, dismissed: true }); },
  };
}

function bindings({
  global = [globalNotice], personal = [personalNotice], reads = [], dismissals = [], participated = new Map(), calls = [],
}: {
  global?: StoredNotification[];
  personal?: StoredNotification[];
  reads?: { notificationId: string; stage: NotificationLastReadStage }[];
  dismissals?: string[];
  participated?: Map<string, number>;
  calls?: string[];
} = {}): NotificationBindings {
  const page = (notices: StoredNotification[], query: ReturnType<typeof feedDiscoveryQueryCodec.decode>['data']) => {
    const readStages = new Map(query.reads.map((read) => [read.notificationId, read.stage]));
    return notices.map(createNotificationDiscoveryMetadata)
      .sort((left, right) => compareNotificationReminders(left, right, query.now, readStages))
      .slice(query.offset, query.offset + query.limit);
  };
  return {
    accountKey() { return accountKey; },
    SharedFeedActor: { getByName() { return {
      async discovery(input) {
        calls.push('SharedFeed.discovery');
        return discoveryPageCodec.encode({ items: page(global, feedDiscoveryQueryCodec.decode(input).data) });
      },
      async unreadTargets(now) {
        calls.push('SharedFeed.unreadTargets');
        return unreadTargetsCodec.encode({ now, notifications: global.map((notice) => ({
          notificationId: notice.id, stage: getNotificationStage(notice, now),
        })) });
      },
      async contains(input) { return referenceExistsCodec.encode(global.some((notice) => notice.id === referenceLookupCodec.decode(input).data.id)); },
    }; } },
    inbox() { return {
      async listView(input) {
        calls.push('Inbox.listView');
        return inboxListViewCodec.encode({ items: page(personal, { ...discoveryQueryCodec.decode(input).data, reads }), reads, dismissals });
      },
      async countUnread(input) {
        calls.push('Inbox.countUnread');
        const { now, notifications } = unreadTargetsCodec.decode(input).data;
        const readStages = new Map(reads.map((read) => [read.notificationId, read.stage]));
        const personalCount = personal.filter((notice) =>
          (readStages.get(notice.id) ?? 0) < getNotificationStage(notice, now)).length;
        return unreadCountCodec.encode(personalCount + notifications.filter((notice) =>
          (readStages.get(notice.notificationId) ?? 0) < notice.stage).length);
      },
      async contains(input) { return referenceExistsCodec.encode(personal.some((notice) => notice.id === referenceLookupCodec.decode(input).data.id)); },
      async clearDismissed() {},
    }; },
    NotificationActor: { getByName(id) {
      const notice = [...global, ...personal].find((candidate) => candidate.id === id)!;
      const owner = actor(notice, participated.get(id));
      return {
        ...owner,
        async participation(input) { calls.push(`Notification.participation:${id}`); return owner.participation(input); },
      };
    } },
  };
}

async function cookie(source: 'primary' | 'embed' = 'primary', now = new Date()): Promise<string> {
  const config = readAuthSessionRuntimeConfig(environment);
  const issued = await createDiscordSessionToken({
    id: subject, username: 'test_user', displayName: 'Test user', avatarHash: null,
  }, config, DAOYUAN_WIKI_LEGAL_VERSION, now);
  return `${source === 'primary' ? config.primaryCookieName : config.embedCookieName}=${issued.token}`;
}

describe('notification consumer HTTP boundaries', () => {
  beforeEach(() => {
    for (const [key, value] of Object.entries(environment)) vi.stubEnv(key, value);
    vi.stubEnv('VERCEL_ENV', 'development');
    bindingLoader.mockResolvedValue(bindings());
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    { path: '/api/notifications', operation: getNotifications },
    { path: '/api/notifications/unread-count', operation: getNotificationUnreadCount },
  ])('requires a current session and marks errors private for $path', async ({ path, operation }) => {
    const response = await operation(new Request(`${origin}${path}`));
    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(notificationErrorCodec.decode(await response.json()).data.code).toBe('UNAUTHENTICATED');
    const expired = await cookie('primary', new Date(Date.now() - 31 * 24 * 60 * 60 * 1_000));
    expect((await operation(new Request(`${origin}${path}`, { headers: { Cookie: expired } }))).status).toBe(401);
  });

  it('records the failing storage stage of an unavailable response with its target and original exception', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const current = bindings();
    const feed = current.SharedFeedActor.getByName('site');
    bindingLoader.mockResolvedValue({
      ...current,
      SharedFeedActor: { getByName() { return { ...feed, async contains() {
        throw Object.assign(new Error(`Durable Object reset for ${subject}`), { retryable: true, remote: true });
      } }; } },
    });
    const vote = (body: unknown) => voteNotification(new Request(`${origin}/api/notifications/${globalNotice.id}`, {
      method: 'POST', headers: { Cookie: 'daoyuan-session-development=invalid', Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }), globalNotice.id);
    const request = async () => getNotification(new Request(`${origin}/api/notifications/${globalNotice.id}`, {
      headers: { Cookie: await cookie() },
    }), globalNotice.id);

    const response = await request();
    expect(response.status).toBe(503);
    expect(notificationErrorCodec.decode(await response.json()).data.code).toBe('UNAVAILABLE');
    expect(errors).toHaveBeenCalledOnce();
    const record = JSON.parse(String(errors.mock.calls[0]![0])) as Record<string, unknown>;
    expect(record).toEqual({
      event: 'notification_failure', surface: 'api', operation: 'details', outcome: 'failed',
      failureId: expect.any(String),
      errorCode: 'UNAVAILABLE', status: 503, accountKey, notificationId: globalNotice.id,
      errorType: 'Error', retryable: true, remote: true,
      exception: {
        name: 'Error', message: `Durable Object reset for ${subject}`, stack: expect.any(String),
        properties: { retryable: true, remote: true },
      },
      phase: 'wiki.notifications.visibility', durationMs: expect.any(Number),
    });
    // The public 503 carries only the record's ID, never its target or cause.
    expect(response.headers.get('X-DaoYuan-Failure-Id')).toBe(record.failureId);

    errors.mockClear();
    bindingLoader.mockResolvedValue(bindings());
    expect((await vote({ invalid: true })).status).toBe(401);
    const invalid = await voteNotification(new Request(`${origin}/api/notifications/not-an-id`, {
      method: 'POST', headers: { Cookie: await cookie(), Origin: origin }, body: '{}',
    }), 'not-an-id');
    expect(invalid.status).toBe(400);
    expect(errors).not.toHaveBeenCalled();
  });

  it('serves the aggregated count with one Inbox and one feed RPC', async () => {
    const calls: string[] = [];
    const current = bindings({ calls });
    const feed = current.SharedFeedActor.getByName('site');
    const unexpectedRead = async () => { throw new Error('Count requests must not load notification pages'); };
    bindingLoader.mockResolvedValue({
      ...current,
      SharedFeedActor: { getByName() { return { ...feed, discovery: unexpectedRead }; } },
      inbox(key: string) { return { ...current.inbox(key), listView: unexpectedRead }; },
      NotificationActor: { getByName() { throw new Error('Count requests must not load notification details'); } },
    });

    const response = await getNotificationUnreadCount(new Request(`${origin}/api/notifications/unread-count`, {
      headers: { Cookie: await cookie() },
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('vary')).toContain('Cookie');
    expect(notificationUnreadCountCodec.decode(await response.json()).data).toEqual({ unreadCount: 2 });
    expect(calls).toEqual(['SharedFeed.unreadTargets', 'Inbox.countUnread']);
  });

  it('reads the unread count again from a fresh Inbox stub after a retryable platform failure', async () => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const calls: string[] = [];
    const current = bindings({ calls });
    const inactive = Object.assign(new Error('Connection closed: this Durable Object instance is no longer active.'), { retryable: true, remote: true });
    let lookups = 0;
    bindingLoader.mockResolvedValue({
      ...current,
      inbox(key: string) {
        lookups += 1;
        const stub = current.inbox(key);
        return lookups === 1 ? { ...stub, async countUnread() { throw inactive; } } : stub;
      },
    });

    const response = await getNotificationUnreadCount(new Request(`${origin}/api/notifications/unread-count`, {
      headers: { Cookie: await cookie() },
    }));
    expect(response.status).toBe(200);
    expect(notificationUnreadCountCodec.decode(await response.json()).data).toEqual({ unreadCount: 2 });
    expect(lookups).toBe(2);
    expect(calls).toEqual(['SharedFeed.unreadTargets', 'Inbox.countUnread']);
    expect(errors).not.toHaveBeenCalled();
    expect(warnings).toHaveBeenCalledOnce();
    expect(JSON.parse(String(warnings.mock.calls[0]![0]))).toMatchObject({
      event: 'notification_failure', surface: 'api', operation: 'unread_count', outcome: 'rescheduled',
      accountKey, retryable: true, remote: true, exception: { message: inactive.message },
    });
  });

  it('returns 503 with the original cause after the bounded unread-count retries are exhausted', async () => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const current = bindings();
    const failures: Error[] = [];
    bindingLoader.mockResolvedValue({
      ...current,
      inbox(key: string) {
        return { ...current.inbox(key), async countUnread() {
          const failure = Object.assign(new Error(`Durable Object reset ${failures.length + 1}`), { retryable: true, remote: true });
          failures.push(failure);
          throw failure;
        } };
      },
    });

    const response = await getNotificationUnreadCount(new Request(`${origin}/api/notifications/unread-count`, {
      headers: { Cookie: await cookie() },
    }));
    expect(response.status).toBe(503);
    expect(notificationErrorCodec.decode(await response.json()).data.code).toBe('UNAVAILABLE');
    expect(failures).toHaveLength(3);
    expect(warnings).toHaveBeenCalledTimes(2);
    expect(errors).toHaveBeenCalledOnce();
    expect(JSON.parse(String(errors.mock.calls[0]![0]))).toMatchObject({
      event: 'notification_failure', surface: 'api', operation: 'unread_count', outcome: 'failed',
      failureId: expect.any(String), errorCode: 'UNAVAILABLE', status: 503, accountKey,
      workload: { transientRetries: 2 }, retryable: true, remote: true,
      exception: { message: 'Durable Object reset 3' },
      phase: 'wiki.notifications.unread_count.storage',
    });
  });

  it.each([
    { name: 'overloaded', failure: Object.assign(new Error('Durable Object is overloaded.'), { retryable: true, overloaded: true }) },
    { name: 'not retryable', failure: Object.assign(new Error('internal error; reference = test'), { remote: true }) },
  ])('does not repeat an unread-count read that is $name', async ({ failure }) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const current = bindings();
    let attempts = 0;
    bindingLoader.mockResolvedValue({
      ...current,
      SharedFeedActor: { getByName(name: string) {
        return { ...current.SharedFeedActor.getByName(name), async unreadTargets() { attempts += 1; throw failure; } };
      } },
    });

    const response = await getNotificationUnreadCount(new Request(`${origin}/api/notifications/unread-count`, {
      headers: { Cookie: await cookie() },
    }));
    expect(response.status).toBe(503);
    expect(attempts).toBe(1);
    expect(warnings).not.toHaveBeenCalled();
  });

  it('records list workload and completed participation reads without notification contents', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const withPolls = { ...globalNotice, polls: [poll] };
    const current = bindings({
      global: [withPolls], personal: [{ ...personalNotice, polls: [poll] }],
      reads: [{ notificationId: globalNotice.id, stage: 1 }],
    });
    const original = new Error('participation read timeout');
    bindingLoader.mockResolvedValue({
      ...current,
      NotificationActor: { getByName(id: string) {
        return { ...current.NotificationActor.getByName(id), async participation() {
          if (id === globalNotice.id) throw original;
          return participatedPollsCodec.encode(0);
        } };
      } },
    });
    const response = await getNotifications(new Request(`${origin}/api/notifications`, {
      headers: { Cookie: await cookie() },
    }));
    expect(response.status).toBe(503);
    const record = JSON.parse(String(errors.mock.calls[0]![0])) as Record<string, unknown>;
    expect(record).toMatchObject({
      operation: 'list',
      exception: {
        properties: { notificationId: globalNotice.id },
        cause: { message: original.message },
      },
      workload: {
        page: 0, discoveryLimit: 21, personalCount: 1, globalCount: 1,
        readCount: 1, dismissalCount: 0, summaryCount: 2,
        participationCount: 2, completedParticipationCount: 1,
      },
    });
    const serialized = JSON.stringify(record);
    expect(serialized).not.toContain(globalNotice.body);
    expect(serialized).not.toContain(personalNotice.title);
    expect(serialized).not.toContain(poll.question);
  });

  it('preserves valid embed fallback and never exposes account routing identity', async () => {
    const response = await getNotification(new Request(`${origin}/api/notifications/${personalNotice.id}`, {
      headers: { Cookie: `daoyuan-session-development=corrupt; ${await cookie('embed')}` },
    }), personalNotice.id);
    expect(response.status).toBe(200);
    expect(response.headers.get('vary')).toContain('Cookie');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const raw = await response.text();
    expect(notificationDetailsCodec.decodeJson(raw).data.audience).toBe('personal');
    expect(raw).not.toContain(subject);
    expect(raw).not.toContain(accountKey);
  });

  it('rejects a mutation with an untrusted origin before accepting its command', async () => {
    const response = await voteNotification(new Request(`${origin}/api/notifications/${globalNotice.id}/vote`, {
      method: 'POST', headers: { Cookie: await cookie(), Origin: 'https://untrusted.example' }, body: '{}',
    }), globalNotice.id);
    expect(response.status).toBe(403);
    expect(notificationErrorCodec.decode(await response.json()).data.code).toBe('FORBIDDEN');
  });

  it('returns a conflict for stale voter-visible content', async () => {
    const response = await voteNotification(new Request(`${origin}/api/notifications/${globalNotice.id}/vote`, {
      method: 'POST', headers: { Cookie: await cookie(), Origin: origin },
      body: voteNotificationCommandCodec.encodeJson({
        pollId: 'ae5a6b35-574c-48f0-8fc2-b98a5175b202',
        selectedOptionIds: ['8e3723b2-ec8f-4cbf-9c5e-5a5617924750'], contentRevision: 1,
      }),
    }), globalNotice.id);
    expect(response.status).toBe(409);
    expect(notificationErrorCodec.decode(await response.json()).data.code).toBe('CONTENT_REVISION_CONFLICT');
  });

  it('rejects malformed and unsupported mutation Envelopes', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const auth = await cookie();
    for (const body of ['{', JSON.stringify({ ...voteCommand, schemaVersion: 999 })]) {
      const response = await voteNotification(new Request(`${origin}/api/notifications/${globalNotice.id}/vote`, {
        method: 'POST', headers: { Cookie: auth, Origin: origin }, body,
      }), globalNotice.id);
      expect(response.status).toBe(400);
    }
    const current = await voteNotification(new Request(`${origin}/api/notifications/${globalNotice.id}/vote`, {
      method: 'POST', headers: { Cookie: auth, Origin: origin }, body: JSON.stringify(voteCommand),
    }), globalNotice.id);
    expect(current.status).toBe(409);
    expect(errors).not.toHaveBeenCalled();
  });

  it('rejects invalid pagination as caller input without reporting an internal error', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await getNotifications(new Request(`${origin}/api/notifications?page=-1`, { headers: { Cookie: await cookie() } }));
    expect(response.status).toBe(400);
    expect(notificationErrorCodec.decode(await response.json()).data.code).toBe('INVALID_REQUEST');
    expect(errors).not.toHaveBeenCalled();
  });

  it.each(['reply', 'exception'] as const)('reports an internally malformed %s as unavailable with decoder issues', async (failure) => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const current = bindings();
    const invalid = inboxListViewCodec.safeDecode({ schemaVersion: 999, data: {} });
    if (invalid.success) throw new Error('Expected an unsupported Inbox response to fail decoding');
    bindingLoader.mockResolvedValue({
      ...current,
      inbox(key: string) { return { ...current.inbox(key), async listView() {
        if (failure === 'exception') throw invalid.error;
        return { schemaVersion: 999, data: {} };
      } }; },
    });
    const response = await getNotifications(new Request(`${origin}/api/notifications`, { headers: { Cookie: await cookie() } }));
    expect(response.status).toBe(503);
    expect(notificationErrorCodec.decode(await response.json()).data.code).toBe('UNAVAILABLE');
    expect(JSON.parse(String(errors.mock.calls[0]![0]))).toMatchObject({
      event: 'notification_failure', operation: 'list', status: 503, accountKey,
      exception: { name: 'ZodError', properties: { issues: expect.any(Array) } },
    });
  });

  it('rejects oversized declared and streaming bodies before JSON decoding', async () => {
    const auth = await cookie();
    const declared = await voteNotification(new Request(`${origin}/api/notifications/${globalNotice.id}/vote`, {
      method: 'POST', headers: { Cookie: auth, Origin: origin, 'Content-Length': '100000000' }, body: JSON.stringify(voteCommand),
    }), globalNotice.id);
    expect(declared.status).toBe(400);
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array(16_001)); },
      cancel() { cancelled = true; },
    });
    const chunked = await voteNotification(new Request(`${origin}/api/notifications/${globalNotice.id}/vote`, {
      method: 'POST', headers: { Cookie: auth, Origin: origin }, body: stream, ...{ duplex: 'half' },
    }), globalNotice.id);
    expect(chunked.status).toBe(400);
    expect(cancelled).toBe(true);
  });

  it.each([0, 1, 20])('uses 2 + P RPCs for a full page containing %i voting notices', async (pollCount) => {
    const notices = Array.from({ length: 20 }, (_, index): StoredNotification => ({
      ...globalNotice, id: noticeId(index + 1), publishedAt: 20 - index,
      audience: index % 2 === 0 ? globalNotice.audience : personalNotice.audience,
      polls: index < pollCount ? [poll] : [], closesAt: index < pollCount ? Date.now() + 60_000 : null,
    }));
    const calls: string[] = [];
    bindingLoader.mockResolvedValue(bindings({
      global: notices.filter((notice) => notice.audience.type === 'global'),
      personal: notices.filter((notice) => notice.audience.type === 'personal'), calls,
    }));
    const response = await getNotifications(new Request(`${origin}/api/notifications`, { headers: { Cookie: await cookie() } }));
    expect(response.status).toBe(200);
    const list = notificationListCodec.decode(await response.json()).data;
    expect(list.items.map((notice) => notice.id)).toEqual(notices.map((notice) => notice.id));
    expect(list.hasMore).toBe(false);
    expect([...calls].sort()).toEqual([
      'SharedFeed.discovery', 'Inbox.listView',
      ...notices.slice(0, pollCount).map((notice) => `Notification.participation:${notice.id}`),
    ].sort());
    expect(calls).toHaveLength(2 + pollCount);
  });

  it('merges invitation/results reminders with personal reads and participation across pages', async () => {
    const now = Date.now();
    const finished: StoredNotification = {
      ...globalNotice, polls: [poll, { ...poll, id: '247847c9-8b94-4015-bae7-d956022c7b21' }],
      closesAt: now - 5_000,
    };
    const active: StoredNotification = { ...personalNotice, publishedAt: now - 10_000, polls: [poll], closesAt: now + 60_000 };
    const older = Array.from({ length: 19 }, (_, index): StoredNotification => ({
      ...globalNotice, id: noticeId(index + 1), publishedAt: (19 - index) * 1_000,
      audience: index % 2 === 0 ? globalNotice.audience : personalNotice.audience,
    }));
    bindingLoader.mockResolvedValue(bindings({
      global: [finished, ...older.filter((notice) => notice.audience.type === 'global')],
      personal: [active, ...older.filter((notice) => notice.audience.type === 'personal')],
      reads: [finished, active, older[0]].map((notice) => ({ notificationId: notice.id, stage: 1 })),
      participated: new Map([[finished.id, 1]]),
    }));
    const auth = await cookie();
    const response = await getNotifications(new Request(`${origin}/api/notifications`, { headers: { Cookie: auth } }));
    expect(response.status).toBe(200);
    const first = notificationListCodec.decode(await response.json()).data;
    // An open poll outranks even a fresher result reminder.
    expect(first.items.map((notice) => notice.id)).toEqual([active.id, finished.id, ...older.slice(1).map((notice) => notice.id)]);
    expect(first.items.slice(0, 4)).toMatchObject([
      { audience: 'personal', currentStage: 1, unread: false, pollCount: 1, participatedPolls: 0 },
      { title: finished.title, audience: 'global', currentStage: 2, unread: true, pollCount: 2, participatedPolls: 1 },
      { audience: 'personal', currentStage: 1, unread: true, pollCount: 0, participatedPolls: 0 },
      { audience: 'global', currentStage: 1, unread: true, pollCount: 0, participatedPolls: 0 },
    ]);
    expect(first).toMatchObject({ page: 0, hasMore: true });
    const nextResponse = await getNotifications(new Request(`${origin}/api/notifications?page=1`, { headers: { Cookie: auth } }));
    expect(nextResponse.status).toBe(200);
    const next = notificationListCodec.decode(await nextResponse.json()).data;
    expect(next.items.map((notice) => notice.id)).toEqual([older[0].id]);
    expect(next).toMatchObject({ page: 1, hasMore: false });
  });

  it('keeps the visible page readable when a voting notice is deleted after its discovery snapshot', async () => {
    const voting = { ...globalNotice, polls: [poll], closesAt: Date.now() + 60_000 };
    const current = bindings({ global: [voting] });
    bindingLoader.mockResolvedValue({
      ...current,
      NotificationActor: { getByName() { return {
        ...actor(voting),
        async participation() { return notificationErrorCodec.encode({ code: 'NOT_FOUND' }); },
      }; } },
    });
    const response = await getNotifications(new Request(`${origin}/api/notifications`, { headers: { Cookie: await cookie() } }));
    expect(response.status).toBe(200);
    expect(notificationListCodec.decode(await response.json()).data.items.map((notice) => notice.id)).toEqual([personalNotice.id]);
  });

  it('filters global and personal account dismissals from the list and count', async () => {
    const remaining = { ...globalNotice, id: noticeId(1) };
    bindingLoader.mockResolvedValue(bindings({
      global: [globalNotice, remaining], dismissals: [globalNotice.id, personalNotice.id],
      reads: [globalNotice, personalNotice].map(({ id }) => ({ notificationId: id, stage: 1 })),
    }));
    const headers = { Cookie: await cookie() };
    const list = await getNotifications(new Request(`${origin}/api/notifications`, { headers }));
    expect(notificationListCodec.decode(await list.json()).data.items).toMatchObject([{ id: remaining.id }]);
    const count = await getNotificationUnreadCount(new Request(`${origin}/api/notifications/unread-count`, { headers }));
    expect(notificationUnreadCountCodec.decode(await count.json()).data.unreadCount).toBe(1);
  });

  it('dismisses a visible notice and restores it without requiring an owner read', async () => {
    const auth = await cookie();
    const mutate = (dismissed: boolean) => dismissNotification(new Request(`${origin}/api/notifications/${globalNotice.id}/dismiss`, {
      method: 'POST', headers: { Cookie: auth, Origin: origin }, body: dismissNotificationCommandCodec.encodeJson({ dismissed }),
    }), globalNotice.id);
    const hidden = await mutate(true);
    expect(hidden.status).toBe(200);
    expect(dismissNotificationResultCodec.decode(await hidden.json()).data).toEqual({ id: globalNotice.id, dismissed: true });
    bindingLoader.mockResolvedValue({
      ...bindings(),
      NotificationActor: { getByName() { throw new Error('Restore must not read notification owners'); } },
    });
    const restored = await mutate(false);
    expect(dismissNotificationResultCodec.decode(await restored.json()).data).toEqual({ id: globalNotice.id, dismissed: false });
  });

  it('returns the owner rejection for an open poll', async () => {
    bindingLoader.mockResolvedValue({
      ...bindings(),
      NotificationActor: { getByName() { return {
        ...actor(globalNotice), async dismiss() { return notificationErrorCodec.encode({ code: 'POLL_OPEN' }); },
      }; } },
    });
    const response = await dismissNotification(new Request(`${origin}/api/notifications/${globalNotice.id}/dismiss`, {
      method: 'POST', headers: { Cookie: await cookie(), Origin: origin },
      body: dismissNotificationCommandCodec.encodeJson({ dismissed: true }),
    }), globalNotice.id);
    expect(response.status).toBe(409);
    expect(notificationErrorCodec.decode(await response.json()).data.code).toBe('POLL_OPEN');
  });

  it('keeps bounded pages when account dismissals leave gaps', async () => {
    const notices = Array.from({ length: 22 }, (_, index): StoredNotification => ({
      ...globalNotice, id: noticeId(index + 1), publishedAt: 22 - index,
    }));
    bindingLoader.mockResolvedValue(bindings({
      global: notices, personal: [], dismissals: [notices[0].id, notices[5].id, noticeId(100)],
      reads: [...notices.map(({ id }) => id), noticeId(100)].map((notificationId) => ({ notificationId, stage: 1 })),
    }));
    const auth = await cookie();
    const page = async (index: number) => notificationListCodec.decode(await (await getNotifications(new Request(`${origin}/api/notifications?page=${index}`, {
      headers: { Cookie: auth },
    }))).json()).data;
    const first = await page(0);
    const second = await page(1);
    expect(first.dismissedIds).toEqual([notices[0].id, notices[5].id, noticeId(100)]);
    expect(second.dismissedIds).toEqual(first.dismissedIds);
    expect(first.hasMore).toBe(true);
    expect(first.items.map((notice) => notice.id)).toEqual(notices.slice(0, 20).filter((_notice, index) => index !== 0 && index !== 5).map((notice) => notice.id));
    expect(second.items.map((notice) => notice.id)).toEqual(notices.slice(20).map((notice) => notice.id));
    expect(second.hasMore).toBe(false);
  });

  it('accepts list RPC payloads that omit the additive dismissals field', () => {
    expect(inboxListViewCodec.decode({ schemaVersion: 1, data: { items: [], reads: [] } }).data.dismissals).toBeUndefined();
  });

  it('rejects a dismiss command without a boolean state', async () => {
    const response = await dismissNotification(new Request(`${origin}/api/notifications/${globalNotice.id}/dismiss`, {
      method: 'POST', headers: { Cookie: await cookie(), Origin: origin },
      body: JSON.stringify({ schemaVersion: 1, data: { dismissed: 'true' } }),
    }), globalNotice.id);
    expect(response.status).toBe(400);
  });

  it('rejects undiscovered IDs on every consumer operation before allocating a notice owner', async () => {
    const unknownId = '39622c62-86da-4c2e-841a-094969c37b9d';
    let createdOwners = 0;
    const current = bindings();
    bindingLoader.mockResolvedValue({
      ...current,
      NotificationActor: { getByName() { createdOwners += 1; return actor(globalNotice); } },
    });
    const auth = await cookie();
    const get = new Request(`${origin}/api/notifications/${unknownId}`, { headers: { Cookie: auth } });
    const post = () => new Request(`${origin}/api/notifications/${unknownId}`, {
      method: 'POST', headers: { Cookie: auth, Origin: origin }, body: '{}',
    });
    for (const response of [await getNotification(get, unknownId), await voteNotification(post(), unknownId), await readNotification(post(), unknownId), await dismissNotification(post(), unknownId)]) {
      expect(response.status).toBe(404);
      expect(notificationErrorCodec.decode(await response.json()).data.code).toBe('NOT_FOUND');
    }
    expect(createdOwners).toBe(0);
  });
});
