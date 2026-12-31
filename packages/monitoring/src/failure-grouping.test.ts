import { describe, expect, it } from 'vitest';

import { readFailureFacts, readFailureFault } from '@daoyuan/monitoring/failure-facts';
import { failureFingerprint } from '@daoyuan/monitoring/failure-grouping';

function tagged(facts: Record<string, unknown>, cause?: unknown): Error {
  return Object.assign(new Error('failed', { cause }), facts);
}

function group(error: unknown, operation: string): string[] {
  return failureFingerprint({
    app: 'workshop', runtime: 'browser', owner: ['session', operation],
    fault: readFailureFault(error), classification: readFailureFacts(error)?.reason,
  });
}

describe('failure grouping', () => {
  it('groups one failed component across the operations that ran into it', () => {
    const moduleFailure = () => tagged(
      { _tag: 'ClientModuleLoadFailed', component: 'preview_session_module', reason: 'module-load-failed' },
      new TypeError(`Failed to fetch dynamically imported module: https://x.test/${Math.random()}.js`),
    );
    const start = group(tagged({ _tag: 'PreviewFailed', reason: 'START_FAILED' }, moduleFailure()), 'preview_start');

    expect(group(moduleFailure(), 'capture_snapshot')).toEqual(start);
    expect(start).toEqual(['workshop', 'component', 'preview_session_module', 'module-load-failed']);
  });

  it('separates two operations and two reasons that no component explains', () => {
    const groups = [
      group(tagged({ _tag: 'RequestFailed', reason: 'request-failed' }), 'list_queue'),
      group(tagged({ _tag: 'RequestFailed', reason: 'request-failed' }), 'get_package_counts'),
      group(tagged({ _tag: 'RequestFailed', reason: 'response-interrupted' }), 'get_package_counts'),
    ];
    expect(new Set(groups.map((parts) => parts.join('/'))).size).toBe(3);
  });

  it('leaves an unknown defect to exception grouping within its operation', () => {
    expect(group(new TypeError('x is undefined'), 'preview_start'))
      .toEqual(['{{ default }}', 'workshop', 'browser', 'session', 'preview_start']);
  });

  it('separates a missing resource from an outage of one component', () => {
    const read = (httpStatus: number) => group(tagged({
      _tag: 'ReadFailed', component: 'release_document', reason: 'http-status', stage: 'response', httpStatus,
    }), 'load_release');
    expect(read(404)).not.toEqual(read(503));
  });

  it('groups by the deepest component and never merges failures nobody recognised', () => {
    const database = tagged({ _tag: 'ConnectFailed', component: 'database', reason: 'connect-failed' });
    expect(group(tagged({ _tag: 'StoreFailed', component: 'store', reason: 'database_connection' }, database), 'save'))
      .toEqual(['workshop', 'component', 'database', 'connect-failed']);
    expect(group(tagged({ _tag: 'StoreFailed', component: 'store', reason: 'unexpected-error' }, new TypeError('x')), 'save')[0])
      .toBe('{{ default }}');
  });

  it('never takes free text, a getter or an untagged property for a stated fact', () => {
    const getter = Object.defineProperty(tagged({ _tag: 'Failed' }), 'reason', { get: () => 'computed' });
    expect(readFailureFacts(getter)).toEqual({ kind: 'Failed' });
    expect(readFailureFacts(tagged({ _tag: 'Failed', reason: 'user typed this', code: 'E_OK' }))).toEqual({ kind: 'Failed', code: 'E_OK' });
    expect(readFailureFault(tagged({ component: 'database', reason: 'x' }))).toBeUndefined();
  });
});
