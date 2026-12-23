import { afterEach, expect, it, vi } from 'vitest';

import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import { reportStandingFailure, WorkshopRouteConfigurationInvalid } from './standing-failure';

afterEach(() => installWorkshopFailureReporter(() => undefined));

it('reports one subject and reason once a minute', () => {
  const reporter = vi.fn();
  installWorkshopFailureReporter(reporter);
  const report = (reason: string, now: number) => reportStandingFailure(new WorkshopRouteConfigurationInvalid({ reason }), {
    boundary: 'http', subsystem: 'identity', operation: 'authorize_test_request', subject: 'test',
  }, undefined, now);

  report('secret_missing', 0);
  report('secret_missing', 59_999);
  expect(reporter).toHaveBeenCalledExactlyOnceWith(expect.any(WorkshopRouteConfigurationInvalid), expect.objectContaining({
    level: 'warning',
    operation: 'authorize_test_request',
    errorProjection: { kind: 'WorkshopRouteConfigurationInvalid', reason: 'secret_missing', field: 'test' },
  }), undefined);

  report('secret_shared', 59_999);
  report('secret_missing', 60_000);
  expect(reporter).toHaveBeenCalledTimes(3);
});
