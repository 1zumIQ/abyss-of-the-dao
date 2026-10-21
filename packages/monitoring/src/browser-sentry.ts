'use client';

import { makeFetchTransport } from '@sentry/browser';
import type * as SentryBrowser from '@sentry/browser';
import type { Client, Envelope, ErrorEvent, EventHint, Transport } from '@sentry/core';

import { readErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { linkedErrorDataIntegration } from '@daoyuan/monitoring/sentry-error-data';
import {
  readBrowserDiagnosticContext,
  SENTRY_MAX_VALUE_LENGTH,
  SENTRY_NORMALIZE_DEPTH,
} from '@daoyuan/monitoring/sentry';

/**
 * The app's framework SDK (`@sentry/nextjs`). Apps pass their own module so one
 * SDK instance, resolved with the app's framework peers, owns the client.
 */
export type BrowserSentrySdk = Pick<typeof SentryBrowser,
  | 'inboundFiltersIntegration'
  | 'functionToStringIntegration'
  | 'globalHandlersIntegration'
  | 'linkedErrorsIntegration'
  | 'httpContextIntegration'
  | 'breadcrumbsIntegration'
  | 'dedupeIntegration'
> & {
  init(options: SentryBrowser.BrowserOptions): unknown;
};

/** App-owned event processing; it keeps error details and redacts credentials. */
export type BrowserSentryEventSanitizer = (event: ErrorEvent, hint: EventHint) => ErrorEvent | null;

const sanitizedEvents = new WeakSet<object>();

/** Browser consent is checked synchronously for every event, including queued errors. */
export function sanitizeConsentedBrowserSentryEvent(
  event: ErrorEvent,
  hint: EventHint,
  sanitize: BrowserSentryEventSanitizer,
): ErrorEvent | null {
  try {
    if (!readErrorReportingPreference().enabled) return null;
    const contexts = { ...event.contexts };
    delete contexts.client;
    const sanitized = sanitize({
      ...event,
      tags: { ...event.tags, 'daoyuan.runtime': 'browser' },
      contexts: { client: readBrowserDiagnosticContext(window), ...contexts },
    }, hint);
    if (sanitized !== null) sanitizedEvents.add(sanitized);
    return sanitized;
  } catch {
    return null;
  }
}

/** Reject SDK-internal events that bypass beforeSend and recheck consent at send time. */
export function guardConsentedBrowserTransport(transport: Transport): Transport {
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
        || !readErrorReportingPreference().enabled
      ) return Promise.resolve({});
      return transport.send(envelope);
    },
    flush: (timeout) => transport.flush(timeout),
  };
}

/**
 * Runs `capture` and resolves whether the destination accepted the event it
 * returns the ID of. A sanitizer drop, a rejected or failed request and a
 * timeout all resolve false. Without consent nothing is captured and the
 * result is undefined, so the caller can still send the failure once consent
 * arrives.
 */
export function captureConsentedBrowserSentryDelivery(
  client: Pick<Client, 'on'> | undefined,
  capture: () => string,
  timeoutMs: number,
): Promise<boolean> | undefined {
  if (!readErrorReportingPreference().enabled) return undefined;
  if (client === undefined) {
    capture();
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    let eventId: string | undefined;
    const cleanups: Array<() => void> = [];
    const settle = (accepted: boolean) => {
      for (const cleanup of cleanups) cleanup();
      resolve(accepted);
    };
    // The SDK emits after an asynchronous send, so the ID is known before any callback.
    cleanups.push(client.on('afterSendEvent', (event, response) => {
      if (eventId === undefined || event.event_id !== eventId) return;
      settle(response.statusCode !== undefined && response.statusCode >= 200 && response.statusCode < 300);
    }));
    const timer = setTimeout(() => settle(false), timeoutMs);
    cleanups.push(() => clearTimeout(timer));
    try {
      eventId = capture();
    } catch {
      settle(false);
    }
  });
}

/**
 * Starts the consented browser SDK with the shared error-only configuration:
 * no Logs, transactions, trace propagation, default PII or DOM/console
 * breadcrumbs. Returns false when initialization fails.
 */
export function initializeConsentedBrowserSentry(Sentry: BrowserSentrySdk, options: Readonly<{
  dsn: string;
  environment: string;
  release?: string;
  sanitize: BrowserSentryEventSanitizer;
}>): boolean {
  try {
    Sentry.init({
      dsn: options.dsn,
      environment: options.environment,
      ...(options.release ? { release: options.release } : {}),
      normalizeDepth: SENTRY_NORMALIZE_DEPTH,
      maxValueLength: SENTRY_MAX_VALUE_LENGTH,
      maxBreadcrumbs: 30,
      sendDefaultPii: false,
      sendClientReports: false,
      enableLogs: false,
      defaultIntegrations: false,
      transport: (transportOptions: Parameters<typeof makeFetchTransport>[0]) => (
        guardConsentedBrowserTransport(makeFetchTransport(transportOptions))
      ),
      tracePropagationTargets: [],
      integrations: [
        Sentry.inboundFiltersIntegration(),
        Sentry.functionToStringIntegration(),
        Sentry.globalHandlersIntegration(),
        Sentry.linkedErrorsIntegration(),
        linkedErrorDataIntegration(),
        Sentry.httpContextIntegration(),
        Sentry.breadcrumbsIntegration({ console: false, dom: false, fetch: true, history: true, xhr: true, sentry: false }),
        Sentry.dedupeIntegration(),
      ],
      beforeSend: (event, hint) => sanitizeConsentedBrowserSentryEvent(event, hint, options.sanitize),
      beforeSendTransaction: () => null,
    });
    return true;
  } catch {
    // Browser observability must never prevent application hydration.
    return false;
  }
}
