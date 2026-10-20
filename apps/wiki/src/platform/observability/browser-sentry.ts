'use client';

import { initializeConsentedBrowserSentry } from '@daoyuan/monitoring/browser-sentry';
import { readBrowserSentryDsn, redactSentryEventUrlQueries } from '@daoyuan/monitoring/sentry';
import * as Sentry from '@sentry/nextjs';

import { setWikiClientRemoteReporter } from './client-failure';

export function initializeWikiBrowserSentry(
  configuredDsn: string | undefined,
  configuredEnvironment: string | undefined,
): boolean {
  const dsn = readBrowserSentryDsn('true', configuredDsn);
  if (dsn === null) return false;
  if (!initializeConsentedBrowserSentry(Sentry, {
    dsn,
    environment: configuredEnvironment ?? 'unknown',
    // Wiki and Workshop share the Sentry project; the tag separates their events.
    sanitize: (event) => redactSentryEventUrlQueries({ ...event, tags: { ...event.tags, 'daoyuan.app': 'wiki' } }),
  })) return false;

  setWikiClientRemoteReporter((error, failure) => {
    Sentry.withScope((scope) => {
      if (failure.failureId !== null) scope.setTag('wiki.failure_id', failure.failureId);
      scope.setTag('wiki.operation', failure.operation);
      scope.setContext('wiki', failure);
      Sentry.captureException(error);
    });
  });
  return true;
}
