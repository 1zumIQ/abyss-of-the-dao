import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { notificationErrorCodec } from '@daoyuan/notifications/contracts';
import type { SanitizedWorkshopFailure } from '@/platform/observability';

afterEach(() => { vi.unstubAllGlobals(); });

describe('notification failure correlation', () => {
  const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';

  it.each(['server', 'decode', 'invalid-id'] as const)('retains the %s failure boundary', async (scenario) => {
    vi.resetModules();
    const { setWorkshopClientRemoteReporter } = await import('@/platform/observability/browser-reporter');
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
});
