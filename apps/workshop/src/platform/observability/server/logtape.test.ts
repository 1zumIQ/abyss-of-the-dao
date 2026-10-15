import type { LogRecord } from '@logtape/logtape';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSanitizedWorkshopFailure } from '@/platform/observability';
import { recordWorkshopFailurePhase } from './failure-phase';
import {
  installWorkshopFailureReporter,
  reportWorkshopFailure,
} from './reporter';
import {
  configureWorkshopServerObservability,
  createWorkshopSafeConsoleSink,
  reportWorkshopServerFailure,
} from './logtape';

afterEach(() => vi.restoreAllMocks());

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

  it('enriches framework reports and deduplicates the same exception', () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(new Error('private framework detail'), { code: '08006' });
    recordWorkshopFailurePhase(error, 'database_connect', 21);
    configureWorkshopServerObservability();
    const context = {
      boundary: 'next-request', subsystem: 'authoring', operation: 'uncaught_request',
    } as const;
    const failure = reportWorkshopServerFailure(error, 'next-node', context);
    expect(failure?.error).toEqual({
      kind: 'UnknownFailure', phase: 'database_connect', durationMs: 21,
      classification: 'database_connection', code: '08006',
    });
    expect(reportWorkshopServerFailure(error, 'next-node', context)).toBeNull();
    expect(output).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(output.mock.calls)).not.toContain('private framework detail');
  });

  it('preserves owner diagnostics through the installed server reporter', () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(new Error('private SQL text'), { code: '40001' });
    recordWorkshopFailurePhase(error, 'transaction_commit', 15);
    installWorkshopFailureReporter((reported, context) => (
      reportWorkshopServerFailure(reported, 'cloudflare-worker', context)
    ));
    configureWorkshopServerObservability();

    const failure = reportWorkshopFailure(error, {
      boundary: 'http', subsystem: 'validation', operation: 'validate_draft',
      httpStatus: 503, httpCode: 'SERVICE_UNAVAILABLE',
      errorProjection: { kind: 'ValidationRequestError', code: 'SERVICE_UNAVAILABLE' },
    });

    expect(failure).toMatchObject({
      error: {
        kind: 'ValidationRequestError',
        code: 'SERVICE_UNAVAILABLE',
        phase: 'transaction_commit',
        durationMs: 15,
        classification: 'database_serialization',
      },
    });
    expect(output).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(output.mock.calls)).not.toContain('private SQL text');
  });

  it('keeps reporting best effort when the installed reporter fails', () => {
    installWorkshopFailureReporter(() => { throw new Error('reporter unavailable'); });

    expect(reportWorkshopFailure(new Error('private provider endpoint'), {
      boundary: 'next-request', subsystem: 'authoring', operation: 'uncaught_request',
    })).toBeUndefined();
  });

  it('rejects an invalid owner projection at the final output boundary', () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('private provider detail');
    recordWorkshopFailurePhase(error, 'validation_snapshot', 2);

    expect(reportWorkshopServerFailure(error, 'cloudflare-worker', {
      boundary: 'http', subsystem: 'validation', operation: 'validate_draft',
      httpStatus: 503,
      errorProjection: { kind: 'ValidationRequestError', variableName: 'private invalid label' },
    })).toBeNull();
    expect(output).not.toHaveBeenCalled();
  });
});
