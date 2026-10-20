import type { LogRecord } from '@logtape/logtape';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createSanitizedWorkshopFailure } from '@/platform/observability';
import { recordFailurePhase } from '@daoyuan/monitoring/failure-phase';
import {
  installWorkshopFailureReporter,
  reportWorkshopFailure,
} from './reporter';
import {
  configureWorkshopServerObservability,
  createWorkshopSafeConsoleSink,
  reportWorkshopServerFailure,
} from './logtape';

const sentry = {
  captureMessage: vi.fn(() => 'event-id'),
  captureException: vi.fn((_error: unknown, _hint?: unknown) => 'event-id'),
  getActiveSpan: () => undefined,
  getClient: () => undefined,
  getIsolationScope: () => undefined,
};

beforeAll(() => configureWorkshopServerObservability({ sentry }));
beforeEach(() => {
  sentry.captureException.mockClear();
  sentry.captureMessage.mockClear();
});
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
  it('serializes the validated failure with only the original exception chain', () => {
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
      exception: new Error('get failed: https://r2.example/current.json?X-Amz-Signature=signature-secret', {
        cause: Object.assign(new TypeError('Network connection lost.'), {
          code: 10001,
          retryable: true,
          detail: 'row secret',
        }),
      }),
      request: { headers: { cookie: 'cookie secret' } },
    }));

    const serialized = output.error.mock.calls[0]?.[0] as string;
    expect(JSON.parse(serialized)).toEqual({
      ...failure,
      exception: [
        {
          name: 'Error',
          message: 'get failed: https://r2.example/current.json?[redacted]',
          stack: expect.stringContaining('https://r2.example/current.json?[redacted]'),
        },
        {
          name: 'TypeError',
          message: 'Network connection lost.',
          code: 10001,
          retryable: true,
          stack: expect.stringContaining('TypeError: Network connection lost.'),
        },
      ],
    });
    expect(serialized).not.toMatch(/credential|secret|cookie|raw template/u);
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
    const error = Object.assign(new Error('connection terminated unexpectedly'), { code: '08006' });
    recordFailurePhase(error, 'database_connect', 21);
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
    expect(JSON.parse(String(output.mock.calls[0]?.[0])).exception).toEqual([{
      name: 'Error', message: 'connection terminated unexpectedly', code: '08006', stack: expect.any(String),
    }]);
  });

  it('preserves owner diagnostics through the installed server reporter', () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(new Error('could not serialize access'), { code: '40001' });
    recordFailurePhase(error, 'transaction_commit', 15);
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
    expect(JSON.parse(String(output.mock.calls[0]?.[0])).exception).toEqual([{
      name: 'Error', message: 'could not serialize access', code: '40001', stack: expect.any(String),
    }]);
  });

  it.each(['next-node', 'cloudflare-worker'] as const)(
    'captures an owner RSC failure once before the generic %s hook', (runtime) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const error = Object.assign(new Error('private draft query'), { code: '57014' });
      recordFailurePhase(error, 'draft_projection', 17);
      const failure = reportWorkshopServerFailure(error, runtime, {
        boundary: 'next-request', subsystem: 'authoring', operation: 'read_draft_editor_page',
        routeType: 'render',
      });

      expect(sentry.captureException).toHaveBeenCalledTimes(1);
      expect(sentry.captureException.mock.calls[0]?.[0]).toBe(error);
      const hint = sentry.captureException.mock.calls[0]?.[1];
      expect(hint).toMatchObject({ extra: { failure } });
      expect(JSON.stringify(hint)).not.toContain('private draft query');

      const genericContext = {
        boundary: 'next-request', subsystem: 'observability', operation: 'handle_next_request',
        routeType: 'render',
      } as const;
      expect(reportWorkshopServerFailure(error, runtime, genericContext)).toBeNull();
      expect(sentry.captureException).toHaveBeenCalledTimes(1);

      // A first report at the generic hook is captured by its provider adapter.
      expect(reportWorkshopServerFailure(new Error('private framework failure'), runtime, genericContext))
        .not.toBeNull();
      expect(sentry.captureException).toHaveBeenCalledTimes(1);
      expect(sentry.captureMessage).not.toHaveBeenCalled();
    },
  );

  it('keeps reporting best effort when the installed reporter fails', () => {
    installWorkshopFailureReporter(() => { throw new Error('reporter unavailable'); });

    expect(reportWorkshopFailure(new Error('private provider endpoint'), {
      boundary: 'next-request', subsystem: 'authoring', operation: 'uncaught_request',
    })).toBeUndefined();
  });

  it('rejects an invalid owner projection at the final output boundary', () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('private provider detail');
    recordFailurePhase(error, 'validation_snapshot', 2);

    expect(reportWorkshopServerFailure(error, 'cloudflare-worker', {
      boundary: 'http', subsystem: 'validation', operation: 'validate_draft',
      httpStatus: 503,
      errorProjection: { kind: 'ValidationRequestError', variableName: 'private invalid label' },
    })).toBeNull();
    expect(output).not.toHaveBeenCalled();
  });
});
