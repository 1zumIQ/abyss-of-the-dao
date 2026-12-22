import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createBrowserFailureReports, type BrowserFailureContext } from '@daoyuan/monitoring/browser-failure-reports';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';

type Failure = Readonly<{ failureId: string; operation: string }>;

const SERVER_FAILURE_ID = '3f6f0a52-4f6c-4bb0-8d2a-6f1a0c8a2b11';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

function createReports(sendsUnreported = false) {
  return createBrowserFailureReports<BrowserFailureContext, Failure>({
    label: 'Test', sendsUnreported, createRecord: (_error, { operation }, failureId) => ({ failureId, operation }),
  });
}

describe('browser failure reports', () => {
  it('sends one description of a failure whether the reporter arrives before or after it', async () => {
    // The incident: the inner owner reported first, then a caller's wrapper; which one was
    // sent depended on when the consented SDK had loaded.
    for (const installedFirst of [true, false]) {
      const reports = createReports();
      const reporter = createFakeBrowserFailureReporter<Failure>();
      if (installedFirst) reports.setReporter(reporter);
      const cause = new Error('index unavailable');
      const wrapper = new Error('preview failed', { cause });

      const failureId = reports.report(cause, { operation: 'load_snapshot' });
      expect(reports.report(wrapper, { operation: 'preview_start' }, { capture: cause })).toBe(failureId);
      reports.setReporter(reporter);
      await expect(reports.handle(wrapper, { operation: 'preview_start' }).upload?.()).resolves.toBe('sent');

      expect(reporter.reports).toEqual([{ failure: { failureId, operation: 'load_snapshot' }, error: cause }]);
      expect(reports.contextOf(wrapper)).toEqual({ operation: 'load_snapshot' });
      expect(reports.handle(wrapper, { operation: 'preview_start' }).failureId).toBe(failureId);
    }
  });

  it('keeps the server failure ID of the response and one stable handle per error', () => {
    const reports = createReports();
    const error = new Error('503');
    const failureId = reports.report(error, { operation: 'list_queue', failureId: SERVER_FAILURE_ID });

    expect(failureId).toBe(SERVER_FAILURE_ID);
    expect(reports.handle(error, { operation: 'other' })).toBe(reports.handle(error, { operation: 'other' }));
  });

  it('never offers to send what its owner left unreported', async () => {
    const reports = createReports();
    const rejected = new Error('409');
    reports.note(rejected, { operation: 'decide_submission' });
    expect(reports.handle(rejected, { operation: 'decide_submission' }).upload).toBeNull();
    expect(createReports(true).handle(rejected, { operation: 'decide_submission' }).upload).toEqual(expect.any(Function));
  });
});
