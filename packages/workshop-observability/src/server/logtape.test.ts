import { getLogger, type LogRecord } from '@logtape/logtape';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createSanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import { recordFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { runInvocation } from '@daoyuan/monitoring/invocation';
import {
  installWorkshopFailureReporter,
  mapAndReportWorkshopHttpFailure,
  reportWorkshopFailure,
} from './reporter';
import {
  configureWorkshopServerObservability,
  createWorkshopConsoleSink,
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

function written(output: { mock: { calls: unknown[][] } }): unknown[] {
  return output.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown);
}

describe('Workshop LogTape console sink', () => {
  it('serializes the validated failure with its original exception', () => {
    const output = { error: vi.fn(), warn: vi.fn() };
    const failure = createSanitizedWorkshopFailure(
      Object.assign(new Error('R2 access key is missing'), {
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
    const sink = createWorkshopConsoleSink(output);

    sink(record({
      failure,
      exception: Object.assign(new Error('R2 access key is missing'), { variableName: 'DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID' }),
      request: { headers: { cookie: 'session cookie' } },
    }));

    const serialized = output.error.mock.calls[0]?.[0] as string;
    expect(JSON.parse(serialized)).toEqual({
      ...failure,
      exception: {
        name: 'Error', message: 'R2 access key is missing', stack: expect.any(String),
        properties: { variableName: 'DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID' },
      },
      invocation: expect.any(Object),
    });
    // Only the failure, its exception and invocation are written, never other record properties.
    expect(serialized).not.toMatch(/session cookie|raw template/u);
    expect(output.warn).not.toHaveBeenCalled();
  });

  it('emits the internal event with the original exception for an invalid record', () => {
    const output = { error: vi.fn(), warn: vi.fn() };
    const sink = createWorkshopConsoleSink(output);

    sink(record({ failure: { message: 'invalid' } }));
    sink(record({ failure: { message: 'invalid' }, exception: new Error('Owner failure') }));

    const internal = {
      schemaVersion: 1, event: 'workshop.observability.internal_failure', level: 'error', invocation: expect.any(Object),
    };
    expect(written(output.error)).toEqual([
      internal,
      { ...internal, exception: { name: 'Error', message: 'Owner failure', stack: expect.any(String) } },
    ]);
  });

  it('enriches framework reports with the exception and deduplicates the same exception', () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(new Error('Connection terminated unexpectedly'), { code: '08006' });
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
    expect(written(output)[0]).toMatchObject({
      exception: { message: 'Connection terminated unexpectedly', properties: { code: '08006' } },
    });
  });

  it('answers with the ID of the record an inner owner already logged for the same error', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    configureWorkshopServerObservability();
    installWorkshopFailureReporter((error, context) => reportWorkshopServerFailure(error, 'cloudflare-worker', context));
    const error = new Error('Provider read failed');
    const inner = reportWorkshopServerFailure(error, 'cloudflare-worker', {
      boundary: 'http', subsystem: 'registry', operation: 'registry_read',
    });

    const response = mapAndReportWorkshopHttpFailure(
      error, 'registry', 'read_registry', () => new Response(null, { status: 503 }),
      new Request('https://workshop.example/workshop/api/registry'),
    );

    expect(response.headers.get('X-DaoYuan-Failure-Id')).toBe(inner?.failureId);
    expect(response.headers.get('X-Workshop-Failure-Id')).toBe(inner?.failureId);
  });

  it('keeps the exception on warning records', () => {
    const output = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    configureWorkshopServerObservability();
    reportWorkshopServerFailure(new Error('Publication attempt restarted'), 'cloudflare-worker', {
      level: 'warning', boundary: 'scheduled', subsystem: 'publication', operation: 'recover_publication_restarted',
    });
    expect(written(output)).toEqual([expect.objectContaining({
      level: 'warning', exception: expect.objectContaining({ message: 'Publication attempt restarted' }),
    })]);
    expect(sentry.captureException).not.toHaveBeenCalled();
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
    expect(written(output)[0]).toMatchObject({ exception: { message: 'could not serialize access' } });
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

  it('names what broke when the console cannot take a record', () => {
    const failure = createSanitizedWorkshopFailure(new Error('Owner failure'), 'cloudflare-worker', {
      boundary: 'http', subsystem: 'assets', operation: 'generate_upload_token',
    });
    const output = { error: vi.fn(), warn: vi.fn() };
    output.error.mockImplementationOnce(() => { throw new Error('console unavailable'); });

    createWorkshopConsoleSink(output)(record({ failure, exception: new Error('Owner failure') }));

    expect(JSON.parse(String(output.error.mock.calls[1]?.[0]))).toMatchObject({
      event: 'workshop.observability.internal_failure',
      operation: 'generate_upload_token',
      exception: { message: 'Owner failure' },
      reportingError: { message: 'console unavailable' },
    });
  });

  it('writes the internal record when the server reporter itself breaks', () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(getLogger(['daoyuan', 'workshop', 'failure', 'validation']), 'error')
      .mockImplementation(() => { throw new Error('logger unavailable'); });

    expect(reportWorkshopServerFailure(new Error('Snapshot read failed'), 'cloudflare-worker', {
      boundary: 'http', subsystem: 'validation', operation: 'validate_draft',
    })).toBeNull();
    expect(written(output)).toEqual([expect.objectContaining({
      event: 'workshop.observability.internal_failure',
      operation: 'validate_draft',
      exception: expect.objectContaining({ message: 'Snapshot read failed' }),
      reportingError: expect.objectContaining({ message: 'logger unavailable' }),
    })]);
  });

  it('keeps the original exception when an owner projection is invalid', () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('Validation snapshot read failed');
    recordFailurePhase(error, 'validation_snapshot', 2);

    expect(reportWorkshopServerFailure(error, 'cloudflare-worker', {
      boundary: 'http', subsystem: 'validation', operation: 'validate_draft',
      httpStatus: 503,
      errorProjection: { kind: 'ValidationRequestError', variableName: 'invalid label with spaces' },
    })).toBeNull();
    expect(written(output)).toEqual([{
      schemaVersion: 1, event: 'workshop.observability.internal_failure', level: 'error',
      boundary: 'http', subsystem: 'validation', operation: 'validate_draft',
      exception: { name: 'Error', message: 'Validation snapshot read failed', stack: expect.any(String) },
      invocation: expect.any(Object),
    }]);
  });

  it('names the invocation and isolate a failure record was written in', async () => {
    const output = { error: vi.fn(), warn: vi.fn() };
    const failure = createSanitizedWorkshopFailure(new Error('step failed'), 'cloudflare-worker', {
      level: 'error', boundary: 'workflow', subsystem: 'publication', operation: 'publish_assets',
    });
    const sink = createWorkshopConsoleSink(output);

    await runInvocation(
      { trigger: 'workflow_step', operation: 'publish assets', executionId: 'publication-1' },
      async () => sink(record({ failure })),
    );

    expect(written(output.error)).toEqual([expect.objectContaining({
      invocation: expect.objectContaining({
        isolateId: expect.stringMatching(/^[0-9a-f]{16}$/u),
        trigger: 'workflow_step',
        operation: 'publish assets',
        executionId: 'publication-1',
      }),
    })]);
  });
});
