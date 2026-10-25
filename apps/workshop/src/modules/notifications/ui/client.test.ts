import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { notificationErrorCodec } from '@daoyuan/notifications/contracts';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';

afterEach(() => { vi.unstubAllGlobals(); });

describe('notification failure correlation', () => {
  const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';

  it.each(['server', 'decode', 'invalid-id'] as const)('retains the %s failure boundary', async (scenario) => {
    vi.resetModules();
    const { setWorkshopClientRemoteReporter } = await import('@daoyuan/workshop-observability/browser-reporter');
    const { loadNotifications } = await import('./client');
    const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
    setWorkshopClientRemoteReporter(reporter);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      scenario === 'decode' ? 'not JSON' : JSON.stringify(notificationErrorCodec.encode({ code: 'UNAVAILABLE' })),
      { status: 503, headers: { 'X-Workshop-Failure-Id': scenario === 'invalid-id' ? 'invalid' : failureId } },
    )));

    const error = await loadNotifications(1).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'UNAVAILABLE', failureId: scenario === 'invalid-id' ? null : failureId });
    if (scenario === 'decode') expect(error).toMatchObject({ cause: expect.any(SyntaxError) });
    expect(reporter.reports).toHaveLength(1);
    const { failure: record, error: original } = reporter.reports[0]!;
    expect(original).toBe(error);
    expect(record).toMatchObject({ runtime: 'browser', operation: 'notification_request' });
    if (scenario === 'invalid-id') expect(record.failureId).not.toBe('invalid');
    else expect(record.failureId).toBe(failureId);
  });

  it('separates unconfirmed writes, committed partial writes and failed reads', async () => {
    vi.resetModules();
    const { deleteNotification, loadNotification, notificationFailureDetails } = await import('./client');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const lostWrite = await deleteNotification('id', {}).catch((caught: unknown) => caught);
    expect(notificationFailureDetails(lostWrite, 'delete_notification'))
      .toMatchObject({ code: 'UNAVAILABLE', stage: 'transport', outcome: 'unconfirmed' });
    const lostRead = await loadNotification('id').catch((caught: unknown) => caught);
    expect(notificationFailureDetails(lostRead, 'read_notification'))
      .toMatchObject({ stage: 'transport', outcome: null });

    vi.stubGlobal('fetch', vi.fn(async () => Response.json(
      notificationErrorCodec.encode({ code: 'DISCOVERY_UPDATE_FAILED' }), { status: 503, headers: { 'X-Workshop-Failure-Id': failureId } },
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
