'use client';

import type { Envelope, ErrorEvent, EventHint, Transport } from '@sentry/core';
import { readBrowserDiagnosticContext } from '@daoyuan/monitoring/sentry';

import { sanitizeWorkshopSentryEvent } from '@/platform/observability';
import { readWorkshopErrorReportingPreference } from './error-reporting-preference';

const sanitizedEvents = new WeakSet<object>();

/** Browser consent is checked synchronously for every event, including queued errors. */
export function sanitizeConsentedWorkshopBrowserSentryEvent(
  event: ErrorEvent,
  hint: EventHint,
): ErrorEvent | null {
  try {
    if (!readWorkshopErrorReportingPreference().enabled) return null;
    const sanitized = sanitizeWorkshopSentryEvent({
      ...event,
      contexts: { ...event.contexts, client: readBrowserDiagnosticContext(window) },
    }, hint);
    if (sanitized !== null) sanitizedEvents.add(sanitized);
    return sanitized;
  } catch {
    return null;
  }
}

/** Reject SDK-internal events that bypass beforeSend and recheck consent at send time. */
export function guardWorkshopBrowserTransport(transport: Transport): Transport {
  return {
    send(envelope: Envelope) {
      const [item] = envelope[1];
      const payload: unknown = item?.[1];
      const wasSanitized = typeof payload === 'object'
        && payload !== null
        && sanitizedEvents.delete(payload);
      if (
        !wasSanitized
        || envelope[1].slice(1).some(([header]) => header.type !== 'attachment')
        || item?.[0].type !== 'event'
        || !readWorkshopErrorReportingPreference().enabled
      ) return Promise.resolve({});
      return transport.send(envelope);
    },
    flush: (timeout) => transport.flush(timeout),
  };
}
