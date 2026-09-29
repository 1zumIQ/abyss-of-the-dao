'use client';

import type { ErrorEvent, EventHint } from '@sentry/core';

import { sanitizeWorkshopSentryEvent } from '@/platform/observability';
import { readWorkshopErrorReportingPreference } from './error-reporting-preference';

/** Browser consent is checked synchronously for every event, including queued errors. */
export function sanitizeConsentedWorkshopBrowserSentryEvent(
  event: ErrorEvent,
  hint: EventHint,
): ErrorEvent | null {
  if (!readWorkshopErrorReportingPreference().enabled) return null;
  return sanitizeWorkshopSentryEvent(event, hint, { allowOriginalError: true });
}
