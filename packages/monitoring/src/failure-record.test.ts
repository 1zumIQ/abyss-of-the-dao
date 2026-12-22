import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { runServerEffect } from '@daoyuan/monitoring/effect';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import {
  createServerFailureRecord,
  logServerFailure,
} from '@daoyuan/monitoring/failure-record';
import { parseFailureId } from '@daoyuan/monitoring/failure-reference';
import { isFailureRecorded, recordedFailureId } from '@daoyuan/monitoring/recorded-failures';

class PurgeRejected extends Data.TaggedError('PurgeRejected')<{ readonly status: number }> {}

afterEach(() => vi.restoreAllMocks());

function loggedRecords(output: { mock: { calls: unknown[][] } }): unknown[] {
  return output.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown);
}

describe('createServerFailureRecord', () => {
  it('names the operation and stage from the Effect spans when the owner names none', async () => {
    const error = new PurgeRejected({ status: 503 });
    const purge = Effect.fn('wiki.page-refresh')(function* () {
      return yield* Effect.fail(error).pipe(Effect.withSpan('wiki.page-refresh.purge'));
    });
    await runServerEffect(purge()).catch(() => undefined);

    const record = createServerFailureRecord('wiki', { event: 'wiki_page_refresh_failure' }, error);

    expect(record).toMatchObject({
      app: 'wiki',
      event: 'wiki_page_refresh_failure',
      operation: 'wiki.page-refresh',
      stage: 'wiki.page-refresh.purge',
      failureKind: 'failure',
      errorType: 'PurgeRejected',
    });
    expect(parseFailureId(record.failureId)).toBe(record.failureId);
  });

  it('keeps the owner\'s operation, stage and the phase it recorded', async () => {
    const error = new Error('dispatch failed');
    await runFailurePhase('dispatch', () => Promise.reject(error)).catch(() => undefined);

    const record = createServerFailureRecord('wiki', {
      event: 'applause_cron_failure',
      operation: 'revalidate_weekly_applause',
      outcome: 'unknown',
    }, error);

    expect(record).toMatchObject({
      operation: 'revalidate_weekly_applause',
      stage: 'dispatch',
      phase: 'dispatch',
      outcome: 'unknown',
      exception: { name: 'Error', message: 'dispatch failed' },
    });
  });
});

describe('logServerFailure', () => {
  it('writes one error line and remembers the error under its ID', () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new TypeError('bad pointer');

    const failureId = logServerFailure('check-ip', { event: 'check_ip_request_failure', operation: 'render_badge' }, error);

    expect(loggedRecords(output)).toMatchObject([{ event: 'check_ip_request_failure', app: 'check-ip', failureId }]);
    expect(recordedFailureId(error)).toBe(failureId);
  });

  it('writes no second record for an error an inner owner recorded, and answers with its ID', () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('store failed');
    const failureId = logServerFailure('wiki', { event: 'store_failure' }, error);

    expect(logServerFailure('wiki', { event: 'wiki_request_failure' }, error)).toBe(failureId);
    expect(isFailureRecorded(new Error('page failed', { cause: error }))).toBe(true);
    expect(loggedRecords(output)).toMatchObject([{ event: 'store_failure', failureId }]);
  });

  it('names the shared component that failed below the operation', () => {
    const cause = Object.assign(new Error('socket closed'), {
      _tag: 'DatabaseConnectFailed', component: 'database', reason: 'connect-failed', stage: 'connect',
    });
    expect(createServerFailureRecord('wiki', { event: 'wiki_request_failure', operation: 'render' }, new Error('page', { cause })))
      .toMatchObject({ operation: 'render', fault: { component: 'database', reason: 'connect-failed', stage: 'connect' } });
  });

  it('writes an expected condition as a warning', () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    logServerFailure('wiki', { event: 'wiki_request_canceled' }, undefined, 'warning');

    expect(loggedRecords(warning)).toMatchObject([{ event: 'wiki_request_canceled' }]);
    expect(error).not.toHaveBeenCalled();
  });
});
