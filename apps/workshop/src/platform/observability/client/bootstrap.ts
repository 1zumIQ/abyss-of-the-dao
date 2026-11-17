import { readWorkshopFailureEnvironment } from '@/platform/observability/environment';
import {
  createConsentedSentryFailureReporter,
  initializeConsentedBrowserSentry,
} from '@daoyuan/monitoring/browser-sentry';
import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';
import * as Sentry from '@sentry/nextjs';

import {
  sanitizeWorkshopSentryEvent,
  workshopFailureFingerprint,
} from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import {
  setWorkshopClientRemoteReporter,
  setWorkshopClientWatermarkReporter,
} from '@daoyuan/workshop-observability/browser-reporter';

export function initializeWorkshopBrowserObservability(
  configuredDsn: string | undefined,
  configuredEnvironment: string | undefined,
): boolean {
  const dsn = readEnabledSentryDsn('true', configuredDsn);
  if (dsn === null) return false;
  const environment = readWorkshopFailureEnvironment({ DAOYUAN_ENVIRONMENT: configuredEnvironment });
  if (!initializeConsentedBrowserSentry(Sentry, {
    dsn,
    environment,
    // Vinext replaces this with the identity of this browser build.
    release: process.env.__VINEXT_BUILD_ID,
    sanitize: sanitizeWorkshopSentryEvent,
  })) return false;

  const annotateWorkshopScope = (scope: Sentry.Scope, record: SanitizedWorkshopFailure) => {
    scope.setContext('workshop', { ...record, environment });
    // The SDK deduplicates before beforeSend, so it needs the business grouping here.
    scope.setFingerprint(workshopFailureFingerprint(record));
  };
  setWorkshopClientRemoteReporter(createConsentedSentryFailureReporter(Sentry, annotateWorkshopScope));
  setWorkshopClientWatermarkReporter((watermark) => {
    Sentry.withScope((scope) => {
      annotateWorkshopScope(scope, watermark);
      Sentry.captureMessage('Workshop client profile watermark', 'warning');
    });
  });
  return true;
}
