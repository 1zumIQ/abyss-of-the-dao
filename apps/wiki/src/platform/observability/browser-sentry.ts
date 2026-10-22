'use client';

import {
  captureConsentedBrowserSentryDelivery,
  initializeConsentedBrowserSentry,
} from '@daoyuan/monitoring/browser-sentry';
import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';
import * as Sentry from '@sentry/nextjs';

import { sanitizeWikiSentryEvent } from '@/platform/observability/sentry-event';

import { setWikiClientRemoteReporter } from './client-failure';

const DELIVERY_TIMEOUT_MS = 15_000;

export function initializeWikiBrowserSentry(
  configuredDsn: string | undefined,
  configuredEnvironment: string | undefined,
): boolean {
  const dsn = readEnabledSentryDsn('true', configuredDsn);
  if (dsn === null) return false;
  if (!initializeConsentedBrowserSentry(Sentry, {
    dsn,
    environment: configuredEnvironment ?? 'unknown',
    // Vinext replaces this with the identity of this browser build.
    release: process.env.__VINEXT_BUILD_ID,
    sanitize: sanitizeWikiSentryEvent,
  })) return false;

  setWikiClientRemoteReporter((error, failure) => captureConsentedBrowserSentryDelivery(Sentry.getClient(), () => (
    Sentry.withScope((scope) => {
      if (failure.failureId !== null) scope.setTag('wiki.failure_id', failure.failureId);
      scope.setTag('wiki.operation', failure.operation);
      scope.setContext('wiki', failure);
      return Sentry.captureException(error);
    })
  ), DELIVERY_TIMEOUT_MS));
  return true;
}
