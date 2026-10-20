import type { ErrorEvent, EventHint } from '@sentry/core';
import { redactSentryEventUrlQueries } from '@daoyuan/monitoring/sentry';

import { sanitizedWorkshopFailureSchema } from './contract';
import { wasWorkshopErrorReported, workshopFailureFingerprint } from './sanitizer';

export const WORKSHOP_SENTRY_NORMALIZE_DEPTH = 8;
export const WORKSHOP_SENTRY_MAX_VALUE_LENGTH = 16_384;

/**
 * Keep SDK diagnostics intact apart from URL queries, which signed URLs use for
 * credentials; the safe failure is correlation metadata, not an event whitelist.
 */
export function sanitizeWorkshopSentryEvent(
  event: ErrorEvent,
  hint: EventHint,
): ErrorEvent | null {
  const parsed = sanitizedWorkshopFailureSchema.safeParse(
    event.extra?.failure ?? event.contexts?.workshop,
  );
  if (!parsed.success) {
    return wasWorkshopErrorReported(hint.originalException) ? null : redactSentryEventUrlQueries(event);
  }
  const failure = parsed.data;
  const projected = failure.error;
  return redactSentryEventUrlQueries({
    ...event,
    level: failure.level,
    environment: failure.environment === 'unknown' ? event.environment : failure.environment,
    fingerprint: workshopFailureFingerprint(failure),
    tags: {
      ...event.tags,
      'workshop.failure_id': failure.failureId,
      'workshop.subsystem': failure.subsystem,
      'workshop.operation': failure.operation,
      ...(failure.actionId === undefined ? {} : { 'workshop.action_id': failure.actionId }),
      ...(failure.requestId === undefined ? {} : { 'workshop.request_id': failure.requestId }),
      ...(failure.executionId === undefined ? {} : { 'workshop.execution_id': failure.executionId }),
      ...(failure.attempt === undefined ? {} : { 'workshop.attempt': String(failure.attempt) }),
      ...(projected.classification === undefined ? {} : { 'workshop.classification': projected.classification }),
      ...(projected.code === undefined ? {} : { 'workshop.code': projected.code }),
      ...(projected.phase === undefined ? {} : { 'workshop.stage': projected.phase }),
      ...(projected.field === undefined ? {} : { 'workshop.field': projected.field }),
      ...(projected.reason === undefined ? {} : { 'workshop.reason': projected.reason }),
      ...(projected.providerStatus === undefined ? {} : { 'workshop.provider_status': String(projected.providerStatus) }),
    },
    contexts: { ...event.contexts, workshop: failure },
  });
}
