import type { NotificationFailureRecorder } from '@daoyuan/notifications/server';

const TEST_NOTIFICATION_FAILURE_ID_HEADER = 'X-DaoYuan-Failure-Id';

/** Writes each error record as one console JSON line with a new failure ID, as a deployment does. */
export const testNotificationFailures: NotificationFailureRecorder = Object.freeze({
  write(record: Readonly<Record<string, unknown> & { event: string }>) {
    const failureId = crypto.randomUUID();
    console.error(JSON.stringify({ ...record, failureId }));
    return failureId;
  },
  failureIdHeader: TEST_NOTIFICATION_FAILURE_ID_HEADER,
});
