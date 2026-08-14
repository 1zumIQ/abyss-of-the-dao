import type { LogRecord } from '@logtape/logtape';
import { describe, expect, it, vi } from 'vitest';

import { createSanitizedWorkshopFailure } from '@/platform/observability';
import { createWorkshopSafeConsoleSink } from './logtape';

function record(properties: Record<string, unknown>): LogRecord {
  return {
    category: ['daoyuan', 'workshop', 'failure'],
    level: 'error',
    message: [new Error('raw record secret')],
    rawMessage: 'raw template secret',
    timestamp: Date.now(),
    properties,
  };
}

describe('Workshop LogTape safe console sink', () => {
  it('serializes only the validated failure property', () => {
    const output = { error: vi.fn(), warn: vi.fn() };
    const failure = createSanitizedWorkshopFailure(
      Object.assign(new Error('provider credential secret'), {
        name: 'WorkshopR2ConfigurationError',
        code: 'WORKSHOP_BLOB_PROVIDER_CONFIGURATION_INVALID',
        variableName: 'DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID',
      }),
      'cloudflare-worker',
      {
        boundary: 'http',
        subsystem: 'assets',
        operation: 'generate_upload_token',
        httpStatus: 503,
        httpCode: 'SERVICE_UNAVAILABLE',
      },
    );
    const sink = createWorkshopSafeConsoleSink(output);

    sink(record({
      failure,
      exception: new Error('exception secret'),
      request: { headers: { cookie: 'cookie secret' } },
    }));

    const serialized = output.error.mock.calls[0]?.[0] as string;
    expect(JSON.parse(serialized)).toEqual(failure);
    expect(serialized).not.toMatch(/credential|exception|cookie|raw template/u);
    expect(output.warn).not.toHaveBeenCalled();
  });

  it('emits a fixed internal event for an invalid record', () => {
    const output = { error: vi.fn(), warn: vi.fn() };
    const sink = createWorkshopSafeConsoleSink(output);

    sink(record({ failure: { message: 'private' } }));

    expect(output.error).toHaveBeenCalledWith(JSON.stringify({
      schemaVersion: 1,
      event: 'workshop.observability.internal_failure',
      level: 'error',
    }));
  });
});
