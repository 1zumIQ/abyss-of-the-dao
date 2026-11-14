import { describe, expect, it } from 'vitest';

import { createSanitizedWorkshopFailure } from './sanitizer';
import { reportWorkshopHttpFailure } from './http';
import { installWorkshopFailureReporter, mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';
import type { WorkshopFailureReporter } from '@daoyuan/workshop-observability/failure/contract';

describe('Workshop HTTP failure correlation', () => {
  it.each(['injected', 'installed'] as const)('returns the %s report identity without changing the HTTP outcome', async (mode) => {
    const error = new Error('private provider detail');
    const failure = createSanitizedWorkshopFailure(error, 'cloudflare-worker', {
      boundary: 'http', subsystem: 'assets', operation: 'upload', httpStatus: 503,
    });
    const outcome = {
      response: new Response('safe response', { status: 503, headers: { 'Retry-After': '5', 'Cache-Control': 'no-store' } }),
      status: 503, code: 'SERVICE_UNAVAILABLE', workItemId: '01890d57-02d8-7cc1-98a1-123456789a01',
    };
    let reportContext: unknown;
    const reporter: WorkshopFailureReporter = (_error, context) => { reportContext = context; return failure; };
    const request = new Request('https://example.com/workshop/api/assets/uploads');
    installWorkshopFailureReporter(reporter);
    const response = mode === 'injected'
      ? reportWorkshopHttpFailure(reporter, error, 'assets', 'upload', outcome, request)
      : mapAndReportWorkshopHttpFailure(error, 'assets', 'upload', () => outcome, request);

    expect(response.headers.get('X-Workshop-Failure-Id')).toBe(failure?.failureId);
    expect(reportContext).toMatchObject({ method: 'GET', workItemId: outcome.workItemId });
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('5');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).toBe('safe response');
    expect(JSON.stringify([...response.headers])).not.toContain('private provider detail');
  });

  it('does not invent a report identity when reporting is unavailable', () => {
    const response = reportWorkshopHttpFailure(() => { throw new Error('offline'); }, null, 'assets', 'upload', {
      response: new Response(null, { status: 503 }), status: 503,
    });
    expect(response.status).toBe(503);
    expect(response.headers.has('X-Workshop-Failure-Id')).toBe(false);
  });
});
