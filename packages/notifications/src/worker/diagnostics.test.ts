import { afterEach, expect, it, vi } from 'vitest';

import { recordedServerFailureId } from '@daoyuan/monitoring/failure-record';

import { logNotificationFailure } from './diagnostics';

afterEach(() => {
  vi.restoreAllMocks();
});

function writtenRecord(spy: ReturnType<typeof vi.spyOn>): Record<string, unknown> {
  expect(spy).toHaveBeenCalledOnce();
  return JSON.parse(String(spy.mock.calls[0]?.[0])) as Record<string, unknown>;
}

it('writes one notification_failure error line with the owner facts and the exception', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const failure = new TypeError('socket closed');

  const failureId = logNotificationFailure('socket_request', failure, {
    account: 'account-key',
    notificationId: 'notice-1',
    status: 503,
  });

  expect(writtenRecord(error)).toMatchObject({
    event: 'notification_failure',
    app: 'notifications',
    failureId,
    operation: 'socket_request',
    account: 'account-key',
    notificationId: 'notice-1',
    status: 503,
    errorType: 'TypeError',
    exception: { name: 'TypeError' },
  });
});

it('returns the ID a later boundary finds for the same error', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const failure = new Error('ticket store unavailable');

  const failureId = logNotificationFailure('ticket', failure);

  expect(recordedServerFailureId(failure)).toBe(failureId);
});
