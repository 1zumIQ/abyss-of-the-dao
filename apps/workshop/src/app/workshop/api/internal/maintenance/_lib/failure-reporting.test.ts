import { describe, expect, it, vi } from 'vitest';

import {
  createWorkshopMaintenanceFailureReporter,
} from './failure-reporting';

describe('Workshop maintenance failure reporting', () => {
  it('routes terminal failures through the shared never-throw reporter', () => {
    const failure = new Error('private provider detail');
    const report = vi.fn(() => {
      throw new Error('reporter unavailable');
    });
    const reporter = createWorkshopMaintenanceFailureReporter('registry', report);

    expect(() => reporter(
      new Request('https://workshop.example/private?token=secret'),
      failure,
    )).not.toThrow();
    expect(report).toHaveBeenCalledWith(failure, {
      boundary: 'maintenance',
      subsystem: 'registry',
      operation: 'run_registry_maintenance',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
    });
  });
});
