// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import {
  presentWorkshopTavernFailure,
  reportWorkshopTavernFailure,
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
  it('links a safe action ID to the original error and preserves existing calls', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const error = new Error('local cause');
      reportWorkshopTavernFailure('prepared apply', error, 'action_apply_1234');
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining('action_apply_1234'), error,
      );
      reportWorkshopTavernFailure('prepared apply', error, 'action_apply_1234');
      expect(log).toHaveBeenCalledTimes(1);
      reportWorkshopTavernFailure('bootstrap', undefined);
      expect(log).toHaveBeenLastCalledWith('[DaoYuan Workshop] Tavern bootstrap failed', undefined);
      reportWorkshopTavernFailure('snapshot capture', null, 'unsafe\nprivate content');
      expect(log).toHaveBeenLastCalledWith('[DaoYuan Workshop] Tavern snapshot capture failed', null);
    } finally {
      log.mockRestore();
    }
  });
});
