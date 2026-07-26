import { describe, expect, it, vi } from 'vitest';

import {
  createWorkshopMaintenanceFailureReporter,
  projectWorkshopMaintenanceFailure,
} from './failure-reporting';

describe('Workshop maintenance failure reporting', () => {
  it('projects only bounded operational labels through nested causes', () => {
    const cause = Object.assign(new Error('postgres://private-credential'), {
      code: 'WORKSHOP_IDENTITY_KEY_CONFIGURATION_INVALID',
      invalidVariables: [
        'DAOYUAN_WORKSHOP_PUBLISHER_HMAC_KEY',
        'unsafe value with spaces',
      ],
    });
    const failure = Object.assign(new Error('private provider URL'), {
      code: 'REGISTRY_MAINTENANCE_CURRENT_INVALID',
      retryable: false,
      cause,
    });

    const projected = projectWorkshopMaintenanceFailure(failure);

    expect(projected).toEqual({
      name: 'Error',
      code: 'REGISTRY_MAINTENANCE_CURRENT_INVALID',
      retryable: false,
      cause: {
        name: 'Error',
        code: 'WORKSHOP_IDENTITY_KEY_CONFIGURATION_INVALID',
        invalidVariables: ['DAOYUAN_WORKSHOP_PUBLISHER_HMAC_KEY'],
      },
    });
    expect(JSON.stringify(projected)).not.toContain('private');
    expect(JSON.stringify(projected)).not.toContain('postgres');
  });

  it('emits one structured event with a validated Vercel request ID', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const reporter = createWorkshopMaintenanceFailureReporter('registry');
    reporter(new Request('https://workshop.example', {
      headers: { 'x-vercel-id': 'iad1::preview-123' },
    }), Object.assign(new Error('secret'), { reason: 'readback-metadata-invalid' }));

    expect(consoleError).toHaveBeenCalledOnce();
    expect(JSON.parse(String(consoleError.mock.calls[0][0]))).toEqual({
      level: 'error',
      event: 'workshop.maintenance.failed',
      target: 'registry',
      requestId: 'iad1::preview-123',
      error: {
        name: 'Error',
        reason: 'readback-metadata-invalid',
      },
    });
  });
});
