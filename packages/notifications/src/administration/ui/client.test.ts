import { afterEach, describe, expect, it, vi } from 'vitest';
import { FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import { notificationErrorCodec } from '@daoyuan/notifications/contracts';
import {
  ADMINISTRATION_TEST_API_PATH,
  administrationTestHost,
  recordedAdministrationFailures,
} from '../../../testing/administration-host';
import { createNotificationAdministrationClient } from './client';

afterEach(() => {
  vi.unstubAllGlobals();
  recordedAdministrationFailures.clear();
});

describe('notification failure correlation', () => {
  const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
  const client = createNotificationAdministrationClient(administrationTestHost);

  it('requests the delivery API path with only the parameters that narrow the list', async () => {
    const fetch = vi.fn(async (_path: string, _init?: RequestInit) => Response.json(notificationErrorCodec.encode({ code: 'FORBIDDEN' }), { status: 403 }));
    vi.stubGlobal('fetch', fetch);
    await client.loadAnnouncements({ search: '', polls: 'all', cursor: null }).catch(() => undefined);
    expect(fetch).toHaveBeenLastCalledWith(ADMINISTRATION_TEST_API_PATH, expect.objectContaining({ method: 'GET', cache: 'no-store' }));
    const cursor = { publishedAt: 1_700_000_000_000, id: '8ca6f7fc-fae0-4469-baf8-59b8fe076d60' };
    await client.loadAnnouncements({ search: '版本 更新', polls: 'open', cursor }).catch(() => undefined);
    const url = new URL(String(fetch.mock.lastCall?.[0]), 'https://admin.test');
    expect(url.pathname).toBe(ADMINISTRATION_TEST_API_PATH);
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: '版本 更新', polls: 'open', cursor: `${cursor.publishedAt}.${cursor.id}` });
    const everything = { search: '', sender: null, sent: 'all', read: 'any' } as const;
    await client.loadMessages({ ...everything, cursor: null }).catch(() => undefined);
    expect(fetch).toHaveBeenLastCalledWith(`${ADMINISTRATION_TEST_API_PATH}/messages`, expect.anything());
    await client.loadMessages({ search: '@qingfeng', sender: 'workflow:review', sent: '7d', read: 'unread', cursor: null }).catch(() => undefined);
    expect(Object.fromEntries(new URL(String(fetch.mock.lastCall?.[0]), 'https://admin.test').searchParams))
      .toEqual({ q: '@qingfeng', sender: 'workflow:review', sent: '7d', read: 'unread' });
  });

  it.each(['server', 'decode'] as const)('retains the %s failure boundary', async (scenario) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      scenario === 'decode' ? 'not JSON' : JSON.stringify(notificationErrorCodec.encode({ code: 'UNAVAILABLE' })),
      { status: 503, headers: { [FAILURE_ID_HEADER]: failureId } },
    )));

    const error = await client.loadMessages({ search: '', sender: null, sent: 'all', read: 'any', cursor: null }).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'UNAVAILABLE', failureId });
    if (scenario === 'decode') expect(error).toMatchObject({ cause: expect.any(SyntaxError) });
    expect(error).toMatchObject({ reason: 'http-status', stage: 'rejected' });
    // The delivery files it under the name the server's own record has.
    expect(recordedAdministrationFailures.get(error as Error)).toEqual({
      operation: 'notifications_messages', endpoint: `${ADMINISTRATION_TEST_API_PATH}/messages`, requestId: null,
    });
  });

  it('separates unconfirmed writes, rejected writes and failed reads', async () => {
    const { deleteNotification, loadNotification } = client;
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const lostWrite = await deleteNotification('id', {}).catch((caught: unknown) => caught);
    expect(lostWrite).toMatchObject({ code: 'UNAVAILABLE', stage: 'transport', outcomeUnknown: true });
    expect(recordedAdministrationFailures.get(lostWrite as Error)).toMatchObject({ outcome: 'unknown' });
    const lostRead = await loadNotification('id').catch((caught: unknown) => caught);
    expect(lostRead).toMatchObject({ stage: 'transport', outcomeUnknown: false });
    expect(recordedAdministrationFailures.get(lostRead as Error)).not.toHaveProperty('outcome');

    vi.stubGlobal('fetch', vi.fn(async () => Response.json(
      notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), { status: 503, headers: { [FAILURE_ID_HEADER]: failureId } },
    )));
    const failedWrite = await deleteNotification('id', {}).catch((caught: unknown) => caught);
    expect(failedWrite).toMatchObject({ failureId, status: 503, stage: 'rejected', outcomeUnknown: true });
    expect(recordedAdministrationFailures.get(failedWrite as Error)).toMatchObject({ outcome: 'unknown' });

    vi.stubGlobal('fetch', vi.fn(async () => Response.json(
      notificationErrorCodec.encode({ code: 'CONTENT_REVISION_CONFLICT' }), { status: 409 },
    )));
    const conflict = await deleteNotification('id', {}).catch((caught: unknown) => caught);
    expect(conflict).toMatchObject({ status: 409, outcomeUnknown: false });
    expect(recordedAdministrationFailures.get(conflict as Error)).toMatchObject({ outcome: 'rejected' });
  });
});
