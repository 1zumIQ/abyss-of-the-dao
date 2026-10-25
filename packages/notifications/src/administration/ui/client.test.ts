import { afterEach, describe, expect, it, vi } from 'vitest';
import { notificationErrorCodec } from '@daoyuan/notifications/contracts';
import {
  ADMINISTRATION_TEST_API_PATH,
  ADMINISTRATION_TEST_FAILURE_ID_HEADER,
  administrationTestHost,
  reportedAdministrationFailures,
} from '../../../testing/administration-host';
import { createNotificationAdministrationClient } from './client';

afterEach(() => {
  vi.unstubAllGlobals();
  reportedAdministrationFailures.length = 0;
});

describe('notification failure correlation', () => {
  const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
  const client = createNotificationAdministrationClient(administrationTestHost);

  it('requests the delivery API path', async () => {
    const fetch = vi.fn(async () => Response.json(notificationErrorCodec.encode({ code: 'FORBIDDEN' }), { status: 403 }));
    vi.stubGlobal('fetch', fetch);
    await client.loadNotifications(2).catch(() => undefined);
    expect(fetch).toHaveBeenCalledWith(`${ADMINISTRATION_TEST_API_PATH}?page=2`, expect.objectContaining({ method: 'GET', cache: 'no-store' }));
    // Expected rejections are not reported.
    expect(reportedAdministrationFailures).toEqual([]);
  });

  it.each(['server', 'decode'] as const)('retains the %s failure boundary', async (scenario) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      scenario === 'decode' ? 'not JSON' : JSON.stringify(notificationErrorCodec.encode({ code: 'UNAVAILABLE' })),
      { status: 503, headers: { [ADMINISTRATION_TEST_FAILURE_ID_HEADER]: failureId } },
    )));

    const error = await client.loadNotifications(1).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'UNAVAILABLE', failureId });
    if (scenario === 'decode') expect(error).toMatchObject({ cause: expect.any(SyntaxError) });
    expect(reportedAdministrationFailures).toEqual([{ error, failureId }]);
  });

  it('separates unconfirmed writes, committed partial writes and failed reads', async () => {
    const { deleteNotification, loadNotification, failureDetails: notificationFailureDetails } = client;
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const lostWrite = await deleteNotification('id', {}).catch((caught: unknown) => caught);
    expect(notificationFailureDetails(lostWrite, 'delete_notification'))
      .toMatchObject({ code: 'UNAVAILABLE', stage: 'transport', outcome: 'unconfirmed' });
    const lostRead = await loadNotification('id').catch((caught: unknown) => caught);
    expect(notificationFailureDetails(lostRead, 'read_notification'))
      .toMatchObject({ stage: 'transport', outcome: null });

    vi.stubGlobal('fetch', vi.fn(async () => Response.json(
      notificationErrorCodec.encode({ code: 'DISCOVERY_UPDATE_FAILED' }), { status: 503, headers: { [ADMINISTRATION_TEST_FAILURE_ID_HEADER]: failureId } },
    )));
    const partial = await deleteNotification('id', {}).catch((caught: unknown) => caught);
    expect(notificationFailureDetails(partial, 'delete_notification'))
      .toMatchObject({ failureId, httpStatus: 503, stage: 'rejected', outcome: 'partial' });

    vi.stubGlobal('fetch', vi.fn(async () => Response.json(
      notificationErrorCodec.encode({ code: 'CONTENT_REVISION_CONFLICT' }), { status: 409 },
    )));
    const conflict = await deleteNotification('id', {}).catch((caught: unknown) => caught);
    expect(notificationFailureDetails(conflict, 'delete_notification')).toMatchObject({ httpStatus: 409, outcome: 'rejected' });
  });
});
