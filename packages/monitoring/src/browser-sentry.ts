'use client';

import { makeFetchTransport } from '@sentry/browser';
import type * as SentryBrowser from '@sentry/browser';
import type { Client, Envelope, ErrorEvent, EventHint, Scope, Transport } from '@sentry/core';

import * as Effect from 'effect/Effect';

import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import type { BrowserFailureDelivery, BrowserFailureReporter } from '@daoyuan/monitoring/browser-failure-channel';
import { readErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import { isReportingEnvironment } from '@daoyuan/monitoring/failure-reference';
import { linkedErrorDataIntegration } from '@daoyuan/monitoring/sentry-error-data';
import { readBrowserDiagnosticContext } from '@daoyuan/monitoring/sentry';
import { ERROR_ONLY_SENTRY_OPTIONS } from '@daoyuan/monitoring/sentry-collection';

/**
 * The app's framework SDK (`@sentry/nextjs`). Apps pass their own module so one
 * SDK instance, resolved with the app's framework peers, owns the client.
 */
export type BrowserSentrySdk = Pick<typeof SentryBrowser,
  | 'eventFiltersIntegration'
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
// Event IDs the consent check or app sanitizer dropped. They are never sent,
// so a delivery waiting for one settles as rejected instead of timing out.
const droppedEventIds = new Set<string>();
const dropListeners = new Map<string, () => void>();
const MAX_DROPPED_EVENT_IDS = 32;

function recordDroppedEvent(eventId: string | undefined): void {
  if (eventId === undefined) return;
  const listener = dropListeners.get(eventId);
  if (listener) { listener(); return; }
  // The SDK can process an event before capture returns its ID.
  droppedEventIds.add(eventId);
  if (droppedEventIds.size > MAX_DROPPED_EVENT_IDS) {
    droppedEventIds.delete(droppedEventIds.values().next().value as string);
  }
}

/** Browser consent is checked synchronously for every event, including queued errors. */
export function sanitizeConsentedBrowserSentryEvent(
  event: ErrorEvent,
  hint: EventHint,
  sanitize: BrowserSentryEventSanitizer,
): ErrorEvent | null {
  try {
    if (!readErrorReportingPreference().enabled) {
      recordDroppedEvent(event.event_id);
      return null;
    }
    const contexts = { ...event.contexts };
    delete contexts.client;
    const sanitized = sanitize({
      ...event,
      tags: { ...event.tags, 'daoyuan.runtime': 'browser' },
      contexts: { client: readBrowserDiagnosticContext(window), ...contexts },
    }, hint);
    if (sanitized !== null) sanitizedEvents.add(sanitized);
    else recordDroppedEvent(event.event_id);
    return sanitized;
  } catch {
    recordDroppedEvent(event.event_id);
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
 * Runs `capture` and resolves the delivery evidence for the event it returns
 * the ID of: `accepted` only for a 2xx response; `rejected` for a sanitizer
 * or consent drop, a refused response or a failed request; `unconfirmed` when
 * no response arrived before the timeout, so the event may still arrive.
 * Without consent nothing is captured and the result is undefined, so the
 * caller can still send the failure once consent arrives.
 */
export function captureConsentedBrowserSentryDelivery(
  client: Pick<Client, 'on'> | undefined,
  capture: () => string,
  timeoutMs: number,
  runner: EffectRunner = liveRunner,
): Promise<BrowserFailureDelivery> | undefined {
  if (!readErrorReportingPreference().enabled) return undefined;
  if (client === undefined) {
    capture();
    return Promise.resolve('rejected');
  }
  const settled = Effect.callback<BrowserFailureDelivery>((resume) => {
    let eventId: string | undefined;
    let done = false;
    const cleanups: Array<() => void> = [];
    const release = () => {
      if (done) return;
      done = true;
      for (const cleanup of cleanups) cleanup();
    };
    const settle = (delivery: BrowserFailureDelivery) => {
      if (done) return;
      release();
      resume(Effect.succeed(delivery));
    };
    // The SDK emits after an asynchronous send, so the ID is known before any callback.
    cleanups.push(client.on('afterSendEvent', (event, response) => {
      if (eventId === undefined || event.event_id !== eventId) return;
      settle(response.statusCode !== undefined && response.statusCode >= 200 && response.statusCode < 300
        ? 'accepted' : 'rejected');
    }));
    try {
      eventId = capture();
    } catch {
      settle('rejected');
      return;
    }
    if (droppedEventIds.delete(eventId)) {
      settle('rejected');
      return;
    }
    const id = eventId;
    dropListeners.set(id, () => settle('rejected'));
    cleanups.push(() => { dropListeners.delete(id); });
    // The timeout interrupts the wait: no response arrived, so stop listening.
    return Effect.sync(release);
  });
  return runPromise(settled.pipe(Effect.timeoutOrElse({
    duration: timeoutMs,
    orElse: () => Effect.succeed<BrowserFailureDelivery>('unconfirmed'),
  })), { runner });
}

/** The SDK calls a failure reporter makes; apps pass their framework SDK. */
export type BrowserSentryCaptureSdk = {
  getClient(): Pick<Client, 'on'> | undefined;
  withScope<T>(callback: (scope: Scope) => T): T;
  captureException(exception: unknown): string;
};

/** Covers the asynchronous send and the destination's response. */
const FAILURE_DELIVERY_TIMEOUT_MS = 15_000;

/**
 * Reports each failure as an exception in its own scope, which `annotate`
 * fills with the app's tags and context, and resolves whether Sentry
 * accepted it. Without consent nothing is captured.
 */
export function createConsentedSentryFailureReporter<Failure>(
  Sentry: BrowserSentryCaptureSdk,
  annotate: (scope: Scope, failure: Failure) => void,
): BrowserFailureReporter<Failure> {
  return (failure, error) => captureConsentedBrowserSentryDelivery(Sentry.getClient(), () => (
    Sentry.withScope((scope) => {
      annotate(scope, failure);
      return Sentry.captureException(error);
    })
  ), FAILURE_DELIVERY_TIMEOUT_MS);
}

/**
 * Starts the consented browser SDK with the shared error-only configuration
 * (`ERROR_ONLY_SENTRY_OPTIONS`): no Logs, Metrics, spans, trace propagation,
 * user data, cookies or bodies, and no DOM or console breadcrumbs. Returns
 * false when initialization fails or the environment is local development or
 * a test, which never report.
 */
export function initializeConsentedBrowserSentry(Sentry: BrowserSentrySdk, options: Readonly<{
  dsn: string;
  environment: string;
  release?: string;
  sanitize: BrowserSentryEventSanitizer;
}>): boolean {
  // Local development shares the Preview DSN; its events carry workstation paths.
  if (!isReportingEnvironment(options.environment)) return false;
  try {
    Sentry.init({
      dsn: options.dsn,
      environment: options.environment,
      ...(options.release ? { release: options.release } : {}),
      normalizeDepth: REPORTED_FAILURE_LIMITS.depth,
      maxValueLength: REPORTED_FAILURE_LIMITS.textLength,
      maxBreadcrumbs: 30,
      ...ERROR_ONLY_SENTRY_OPTIONS,
      defaultIntegrations: false,
      transport: (transportOptions: Parameters<typeof makeFetchTransport>[0]) => (
        guardConsentedBrowserTransport(makeFetchTransport(transportOptions))
      ),
      integrations: [
        Sentry.eventFiltersIntegration(),
        Sentry.functionToStringIntegration(),
        Sentry.globalHandlersIntegration(),
        Sentry.linkedErrorsIntegration({ limit: REPORTED_FAILURE_LIMITS.causes }),
        linkedErrorDataIntegration(),
        Sentry.httpContextIntegration(),
        // Console breadcrumbs come only from the console integration, which is not installed.
        Sentry.breadcrumbsIntegration({ dom: false, fetch: true, history: true, xhr: true, sentry: false }),
        Sentry.dedupeIntegration(),
      ],
      beforeSend: (event, hint) => sanitizeConsentedBrowserSentryEvent(event, hint, options.sanitize),
    });
    return true;
  } catch {
    // Browser observability must never prevent application hydration.
    return false;
  }
}
