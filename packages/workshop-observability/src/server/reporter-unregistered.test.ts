import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { readFailureIdHeader } from '@daoyuan/monitoring/failure-reference';
import { uninstallWorkshopFailureReporter } from '@daoyuan/workshop-observability/testing';
import { installWorkshopFailureReporter, mapAndReportWorkshopHttpFailure, reportWorkshopFailure } from './reporter';

// No reporter is installed, as in an isolate whose entry point bypassed its wrapper.
beforeEach(uninstallWorkshopFailureReporter);

afterEach(() => vi.restoreAllMocks());

function written(output: { mock: { calls: unknown[][] } }): Record<string, unknown>[] {
  return output.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
}

it('writes a loud record with a failure ID when no reporter is installed', () => {
  const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const error = new TypeError('sandbox release failed');

  const reported = reportWorkshopFailure(error, {
    level: 'warning',
    boundary: 'workflow',
    subsystem: 'script_review',
    operation: 'release_script_review_agent_sandbox',
  });

  const [record] = written(output);
  expect(record).toMatchObject({
    event: 'workshop.failure',
    reporter: 'unregistered',
    operation: 'release_script_review_agent_sandbox',
    failureId: (reported as { failureId: string }).failureId,
    exception: { name: 'TypeError' },
  });
});

it('answers a failure response with the ID of the record it wrote', () => {
  const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const request = new Request('https://workshop.example/workshop/api/registry/packages');

  const response = mapAndReportWorkshopHttpFailure(new Error('registry read failed'), 'registry', 'read_packages', () => ({
    response: new Response(null, { status: 503 }),
    status: 503,
  }), request);

  expect(readFailureIdHeader(response.headers)).toBe(written(output)[0]?.failureId);
});

it('keeps the failure and its ID when the installed reporter throws, and names what broke', () => {
  const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  installWorkshopFailureReporter(() => { throw new Error('reporter unavailable'); });

  const reported = reportWorkshopFailure(new Error('registry read failed'), {
    boundary: 'http', subsystem: 'registry', operation: 'read_packages',
  });

  expect(written(output)).toEqual([
    expect.objectContaining({
      event: 'workshop.observability.internal_failure',
      operation: 'read_packages',
      reportingError: expect.objectContaining({ message: 'reporter unavailable' }),
    }),
    expect.objectContaining({
      event: 'workshop.failure',
      reporter: 'failed',
      failureId: (reported as { failureId: string }).failureId,
      exception: expect.objectContaining({ message: 'registry read failed' }),
    }),
  ]);
});
