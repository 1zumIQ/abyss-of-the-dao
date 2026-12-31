import type { ErrorEvent, EventHint } from '@sentry/core';
import { daoyuanFailureTags, WORKSHOP_FAILURE_TAGS } from '@daoyuan/monitoring/failure-reference';
import { isFailureRecorded } from '@daoyuan/monitoring/recorded-failures';
import { redactSentryEventUrlQueries, sentryRuntimeFailureKind } from '@daoyuan/monitoring/sentry-event';

import { sanitizedWorkshopFailureSchema } from './contract';
import { describeWorkshopFailure, workshopFailureFingerprint } from './sanitizer';

/**
 * Keep SDK diagnostics intact apart from URL queries, which signed URLs use for
 * credentials; the safe failure is correlation metadata, not an event whitelist.
 */
export function sanitizeWorkshopSentryEvent(
  event: ErrorEvent,
  hint: EventHint,
): ErrorEvent | null {
  const identified = { ...event, tags: { ...event.tags, 'daoyuan.app': 'workshop' } };
  const parsed = sanitizedWorkshopFailureSchema.safeParse(
    event.extra?.failure ?? event.contexts?.workshop,
  );
  if (!parsed.success) {
    return isFailureRecorded(hint.originalException) ? null : redactSentryEventUrlQueries(identified);
  }
  const failure = parsed.data;
  const projected = failure.error;
  const fingerprint = workshopFailureFingerprint(failure);
  const runtimeFailure = failure.runtime === 'browser' ? undefined : sentryRuntimeFailureKind(event);
  const extra = { ...event.extra };
  // LogTape supplies this record in extra; the canonical context below owns it.
  delete extra.failure;
  const contexts = { ...event.contexts };
  delete contexts.workshop;
  return redactSentryEventUrlQueries({
    ...identified,
    ...(event.extra === undefined ? {} : { extra }),
    level: failure.level,
    environment: failure.environment === 'unknown' ? event.environment : failure.environment,
    fingerprint: runtimeFailure === undefined ? fingerprint : [...fingerprint, runtimeFailure],
    tags: {
      ...identified.tags,
      ...daoyuanFailureTags({
        failureId: failure.failureId,
        actionId: failure.actionId,
        requestId: failure.requestId,
        workItemId: failure.workItemId,
        executionId: failure.executionId,
        operation: failure.operation,
        ...describeWorkshopFailure(failure),
        outcome: failure.outcome,
        component: failure.fault?.component,
        attempt: failure.attempt,
        terminal: failure.terminal,
        route: failure.route,
        hostRelease: projected.hostRelease,
        renderDigest: failure.renderDigest,
      }),
      [WORKSHOP_FAILURE_TAGS.failureId]: failure.failureId,
      'daoyuan.runtime': failure.runtime,
      'workshop.boundary': failure.boundary,
      'workshop.subsystem': failure.subsystem,
      [WORKSHOP_FAILURE_TAGS.operation]: failure.operation,
      ...(failure.httpStatus === undefined ? {} : { 'workshop.http_status': String(failure.httpStatus) }),
      ...(failure.httpCode === undefined ? {} : { 'workshop.http_code': failure.httpCode }),
      ...(failure.actionId === undefined ? {} : { [WORKSHOP_FAILURE_TAGS.actionId]: failure.actionId }),
      ...(failure.requestId === undefined ? {} : { 'workshop.request_id': failure.requestId }),
      ...(failure.executionId === undefined ? {} : { 'workshop.execution_id': failure.executionId }),
      ...(failure.workItemId === undefined ? {} : { 'workshop.work_item_id': failure.workItemId }),
      ...(failure.attempt === undefined ? {} : { 'workshop.attempt': String(failure.attempt) }),
      ...(failure.outcome === undefined ? {} : { 'workshop.outcome': failure.outcome }),
      ...(projected.classification === undefined ? {} : { [WORKSHOP_FAILURE_TAGS.classification]: projected.classification }),
      ...(projected.code === undefined ? {} : { 'workshop.code': projected.code }),
      ...(projected.phase === undefined ? {} : { [WORKSHOP_FAILURE_TAGS.stage]: projected.phase }),
      ...(projected.field === undefined ? {} : { [WORKSHOP_FAILURE_TAGS.field]: projected.field }),
      ...(projected.reason === undefined ? {} : { [WORKSHOP_FAILURE_TAGS.reason]: projected.reason }),
      ...(projected.providerStatus === undefined ? {} : { 'workshop.provider_status': String(projected.providerStatus) }),
      ...(projected.origin === undefined ? {} : { [WORKSHOP_FAILURE_TAGS.origin]: projected.origin }),
      ...(projected.checkpoint === undefined ? {} : { [WORKSHOP_FAILURE_TAGS.checkpoint]: projected.checkpoint }),
      ...(projected.hostOperation === undefined ? {} : { [WORKSHOP_FAILURE_TAGS.hostOperation]: projected.hostOperation }),
      ...(projected.hostRelease === undefined ? {} : { 'workshop.host_release': projected.hostRelease }),
    },
    contexts: { workshop: failure, ...contexts },
  });
}
