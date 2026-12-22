// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import { WorkshopTavernHostError } from '../host-operations/errors';
import { createHostFailureReport } from '../host-operations/report';
import {
  formatWorkshopTavernFailureReport,
  presentWorkshopTavernFailure,
  workshopTavernFailureReporter,
  WorkshopTavernRuntimeError,
} from './console-diagnostics';

const trace = '0123456789abcdef0123456789abcdef';

describe('Workshop Tavern failure presentation', () => {
  it('keeps the structured code and complete readable cause chain without a stack', () => {
    const cause = new TypeError('bridge callback exploded');
    const error = new WorkshopTavernRuntimeError('connection-timeout');
    Object.defineProperty(error, 'cause', { value: cause });

    const presentation = presentWorkshopTavernFailure(
      'connection deadline',
      error,
      trace,
    );

    expect(presentation).toMatchObject({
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

    expect(presentWorkshopTavernFailure('frame loading', error, trace)).toMatchObject({
      code: 'runtime-error',
      operation: 'frame loading',
      details: 'Error: circular failure\nCaused by: [circular cause]',
    });
  });

  it('carries the failure ID and the reason its Console report classifies', () => {
    const error = new WorkshopTavernRuntimeError('connection-timeout', {
      cause: new WorkshopTavernHostError('host-operation-timeout', 'Tavern host read timed out'),
    });

    expect(presentWorkshopTavernFailure('frame startup', error, trace)).toMatchObject({
      failureId: trace,
      reason: 'host-operation-timeout',
    });
  });

  it('copies the failure ID, stage and reason as stable single-line facts', () => {
    const error = new WorkshopTavernRuntimeError('connection-timeout', {
      cause: new WorkshopTavernHostError('host-operation-timeout', 'Tavern host read timed out'),
    });
    const report = formatWorkshopTavernFailureReport(
      presentWorkshopTavernFailure('frame startup', error, trace),
      '20261019000000-a1b2c3d',
      { Browser: 'Agent\nwith a line break' },
    );

    expect(report.split('\n').filter((line) => !line.startsWith('Time (UTC)'))).toEqual([
      `Diagnostic ID: ${trace}`,
      'App: scripts',
      'Runtime: tavern',
      'Release: 20261019000000-a1b2c3d',
      'Operation: frame_startup',
      'Reason: host-operation-timeout',
      'Code: connection-timeout',
      'Error: WorkshopTavernRuntimeError [connection-timeout]',
      'Cause 1: WorkshopTavernHostError [DAOYUAN_WORKSHOP_HOST_FAILURE]',
      'Browser: Agent with a line break',
      'Details:',
      'WorkshopTavernRuntimeError: Workshop Tavern runtime failed: connection-timeout',
      'Caused by: WorkshopTavernHostError: Tavern host read timed out',
    ]);
  });

  it('preserves an explicitly undefined Error cause', () => {
    const error = new Error('outer failure', { cause: undefined });

    expect(presentWorkshopTavernFailure('frame loading', error, trace)).toMatchObject({
      code: 'runtime-error',
      operation: 'frame loading',
      details: 'Error: outer failure\nCaused by: undefined',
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
