import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import {
  notificationDetailsCodec,
  notificationErrorCodec,
  notificationListCodec,
  notificationUnreadCountCodec,
  voteNotificationCommandCodec,
} from '@daoyuan/notifications/contracts';
import { createNotificationDetails, createNotificationDiscoveryMetadata, createNotificationSummary } from './rules';
import {
  discoveryPageCodec,
  readRecordsCodec,
  referenceExistsCodec,
  referenceLookupCodec,
  notificationSummaryCodec,
  unreadCountCodec,
  type NotificationBindings,
  type NotificationRpc,
  type StoredNotification,
} from '@/modules/notifications/server/contracts';
import { getNotification, getNotifications, getNotificationUnreadCount, readNotification, voteNotification } from './consumer';

const bindingLoader = vi.hoisted(() => vi.fn());
vi.mock('#wiki/provider/notifications', () => ({ getNotificationBindings: bindingLoader }));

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

function actor(notice: StoredNotification): NotificationRpc {
  return {
    async details() { return notificationDetailsCodec.encode(createNotificationDetails(notice, [], accountKey, 0, Date.now())); },
    async summary() { return notificationSummaryCodec.encode(createNotificationSummary(createNotificationDiscoveryMetadata(notice), 0, 0, Date.now())); },
    async vote() { return notificationErrorCodec.encode({ code: 'CONTENT_REVISION_CONFLICT' }); },
    async acknowledge() { return notificationDetailsCodec.encode(createNotificationDetails(notice, [], accountKey, 1, Date.now())); },
  };
}

function bindings(): NotificationBindings {
  return {
    accountKey() { return accountKey; },
    SharedFeedActor: { getByName() { return {
      async discovery() { return discoveryPageCodec.encode({ items: [createNotificationDiscoveryMetadata(globalNotice)] }); },
      async unreadCount() { return unreadCountCodec.encode(1); },
      async contains(input) { return referenceExistsCodec.encode(referenceLookupCodec.decode(input).data.id === globalNotice.id); },
    }; } },
    inbox() { return {
      async discovery() { return discoveryPageCodec.encode({ items: [createNotificationDiscoveryMetadata(personalNotice)] }); },
      async readRecords() { return readRecordsCodec.encode([]); },
      async unreadCount() { return unreadCountCodec.encode(1); },
      async contains(input) { return referenceExistsCodec.encode(referenceLookupCodec.decode(input).data.id === personalNotice.id); },
    }; },
    NotificationActor: { getByName(id) { return actor(id === personalNotice.id ? personalNotice : globalNotice); } },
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

  it('serves the aggregated count without listing notices or reading notification owners', async () => {
    const current = bindings();
    const feed = current.SharedFeedActor.getByName('site');
    const inbox = current.inbox(accountKey);
    const unexpectedRead = async () => { throw new Error('Count requests must not load notification pages'); };
    bindingLoader.mockResolvedValue({
      ...current,
      SharedFeedActor: { getByName() { return { ...feed, discovery: unexpectedRead }; } },
      inbox() { return { ...inbox, discovery: unexpectedRead }; },
      NotificationActor: { getByName() { throw new Error('Count requests must not load notification details'); } },
    });

    const response = await getNotificationUnreadCount(new Request(`${origin}/api/notifications/unread-count`, {
      headers: { Cookie: await cookie() },
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('vary')).toContain('Cookie');
    expect(notificationUnreadCountCodec.decode(await response.json()).data).toEqual({ unreadCount: 2 });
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
    for (const body of ['{', '{"schemaVersion":999,"data":{}}']) {
      const response = await voteNotification(new Request(`${origin}/api/notifications/${globalNotice.id}/vote`, {
        method: 'POST', headers: { Cookie: await cookie(), Origin: origin }, body,
      }), globalNotice.id);
      expect(response.status).toBe(400);
    }
  });

  it('rejects oversized declared and streaming bodies before JSON decoding', async () => {
    const auth = await cookie();
    const declared = await voteNotification(new Request(`${origin}/api/notifications/${globalNotice.id}/vote`, {
      method: 'POST', headers: { Cookie: auth, Origin: origin, 'Content-Length': '100000000' }, body: '{}',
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

  it('merges shared and personal references using reminder order', async () => {
    const response = await getNotifications(new Request(`${origin}/api/notifications`, { headers: { Cookie: await cookie() } }));
    expect(response.status).toBe(200);
    const list = notificationListCodec.decode(await response.json()).data;
    expect(list.items.map((notice) => notice.id)).toEqual([personalNotice.id, globalNotice.id]);
    expect(list.hasMore).toBe(false);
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
    for (const response of [await getNotification(get, unknownId), await voteNotification(post(), unknownId), await readNotification(post(), unknownId)]) {
      expect(response.status).toBe(404);
      expect(notificationErrorCodec.decode(await response.json()).data.code).toBe('NOT_FOUND');
    }
    expect(createdOwners).toBe(0);
  });
});
