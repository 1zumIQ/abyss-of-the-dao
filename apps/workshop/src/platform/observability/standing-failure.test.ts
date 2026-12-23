import { afterEach, expect, it, vi } from 'vitest';

import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import { reportStandingFailure, WorkshopRouteConfigurationInvalid } from './standing-failure';

afterEach(() => installWorkshopFailureReporter(() => undefined));

it('reports each subject and reason once while it lasts', () => {
  const reporter = vi.fn();
  installWorkshopFailureReporter(reporter);
  const report = (reason: string) => reportStandingFailure(new WorkshopRouteConfigurationInvalid({ reason }), {
    boundary: 'http', subsystem: 'identity', operation: 'authorize_test_request', subject: 'test',
  });

  report('secret_missing');
  report('secret_missing');
  expect(reporter).toHaveBeenCalledExactlyOnceWith(expect.any(WorkshopRouteConfigurationInvalid), expect.objectContaining({
    level: 'warning',
    operation: 'authorize_test_request',
    errorProjection: { kind: 'WorkshopRouteConfigurationInvalid', reason: 'secret_missing', field: 'test' },
  }), undefined);

  report('secret_shared');
  expect(reporter).toHaveBeenCalledTimes(2);
});
