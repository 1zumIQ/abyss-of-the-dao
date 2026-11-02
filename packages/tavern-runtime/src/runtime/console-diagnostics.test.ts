// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import { createHostFailureReport } from '../host-operations/report';
import {
  presentWorkshopTavernFailure,
  workshopTavernFailureReporter,
  WorkshopTavernRuntimeError,
} from './console-diagnostics';

describe('Workshop Tavern failure presentation', () => {
  it('keeps the structured code and complete readable cause chain without a stack', () => {
    const cause = new TypeError('bridge callback exploded');
    const error = new WorkshopTavernRuntimeError('connection-timeout');
    Object.defineProperty(error, 'cause', { value: cause });

    const presentation = presentWorkshopTavernFailure(
      'connection deadline',
      error,
    );

    expect(presentation).toEqual({
      code: 'connection-timeout',
      operation: 'connection deadline',
      details: [
        'WorkshopTavernRuntimeError: Workshop Tavern runtime failed: connection-timeout',
        'Caused by: TypeError: bridge callback exploded',
      ].join('\n'),
    });
    expect(presentation.details).not.toContain(cause.stack);
  });

  it('terminates a circular Error cause without throwing', () => {
    const error = new Error('circular failure');
    Object.defineProperty(error, 'cause', { value: error });

    expect(presentWorkshopTavernFailure('frame loading', error)).toEqual({
      code: 'runtime-error',
      operation: 'frame loading',
      details: 'Error: circular failure\nCaused by: [circular cause]',
    });
  });

  it('preserves an explicitly undefined Error cause', () => {
    const error = new Error('outer failure', { cause: undefined });

    expect(presentWorkshopTavernFailure('frame loading', error)).toEqual({
      code: 'runtime-error',
      operation: 'frame loading',
      details: 'Error: outer failure\nCaused by: undefined',
    });
  });

  it('falls back safely when a structured error cannot be inspected', () => {
    const error = new Proxy(
      new WorkshopTavernRuntimeError('frame-load-invalid'),
      {
        get() {
          throw new TypeError('inspection failed');
        },
      },
    );

    expect(() => presentWorkshopTavernFailure('frame loading', error))
      .not.toThrow();
    expect(presentWorkshopTavernFailure('frame loading', error)).toEqual({
      code: 'runtime-error',
      operation: 'frame loading',
      details: 'Unknown error',
    });
  });
});

describe('Workshop Tavern failure log correlation', () => {
  it('links a safe trace ID to the original error and delivers each thrown object once', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const error = new Error('local cause');
      workshopTavernFailureReporter(createHostFailureReport({
        operation: 'prepared apply', traceId: 'action_apply_1234', actionId: 'action_apply_1234', error,
      }));
      expect(log).toHaveBeenCalledWith(
        '[DaoYuan Workshop] Tavern prepared apply failed [trace=action_apply_1234]', error,
      );
      // Another root reaching the same thrown object does not log it again.
      workshopTavernFailureReporter(createHostFailureReport({
        operation: 'final capture', traceId: 'trace_other_root', error,
      }));
      expect(log).toHaveBeenCalledTimes(1);
      workshopTavernFailureReporter(createHostFailureReport({
        operation: 'bootstrap', traceId: 'trace_bootstrap_1', error: undefined,
      }));
      expect(log).toHaveBeenLastCalledWith(
        '[DaoYuan Workshop] Tavern bootstrap failed [trace=trace_bootstrap_1]', undefined,
      );
      workshopTavernFailureReporter(createHostFailureReport({
        operation: 'snapshot capture', traceId: 'unsafe\nprivate content', error: null,
      }));
      expect(log).toHaveBeenLastCalledWith('[DaoYuan Workshop] Tavern snapshot capture failed', null);
    } finally {
      log.mockRestore();
    }
  });
});
