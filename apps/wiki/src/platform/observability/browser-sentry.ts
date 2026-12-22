'use client';

import {
  createConsentedSentryFailureReporter,
  initializeConsentedBrowserSentry,
} from '@daoyuan/monitoring/browser-sentry';
import { failureFingerprint } from '@daoyuan/monitoring/failure-grouping';
import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';
import * as Sentry from '@sentry/nextjs';

import { sanitizeWikiSentryEvent } from '@daoyuan/wiki-observability/sentry-event';

import { setWikiClientRemoteReporter, type WikiClientFailure } from '@daoyuan/wiki-observability/client';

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

  setWikiClientRemoteReporter(createConsentedSentryFailureReporter(Sentry, (scope, failure: WikiClientFailure) => {
    scope.setTag('wiki.failure_id', failure.failureId);
    scope.setTag('wiki.operation', failure.operation);
    // Browsers word one transport failure differently, so an owner's reason groups it.
    scope.setFingerprint(failureFingerprint({
      app: 'wiki',
      runtime: 'browser',
      owner: [failure.operation],
      fault: failure.fault,
      classification: failure.reason,
      detail: [failure.stage],
      httpStatus: failure.httpStatus,
    }));
    scope.setContext('wiki', failure);
  }));
  return true;
}
