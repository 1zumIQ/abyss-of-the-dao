import { readWorkshopFailureEnvironment } from '@/platform/observability/environment';
import {
  createConsentedSentryFailureReporter,
  initializeConsentedBrowserSentry,
} from '@daoyuan/monitoring/browser-sentry';
import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';
import { captureMessage, withScope, type Scope } from '@sentry/browser';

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
  if (!initializeConsentedBrowserSentry({
    dsn,
    environment,
    // Vinext replaces this with the identity of this browser build.
    release: process.env.__VINEXT_BUILD_ID,
    sanitize: sanitizeWorkshopSentryEvent,
  })) return false;

  const annotateWorkshopScope = (scope: Scope, record: SanitizedWorkshopFailure) => {
    scope.setContext('workshop', { ...record, environment });
    // The SDK deduplicates before beforeSend, so it needs the business grouping here.
    scope.setFingerprint(workshopFailureFingerprint(record));
  };
  setWorkshopClientRemoteReporter(createConsentedSentryFailureReporter(annotateWorkshopScope));
  setWorkshopClientWatermarkReporter((watermark) => {
    withScope((scope) => {
      annotateWorkshopScope(scope, watermark);
      captureMessage('Workshop client profile watermark', 'warning');
    });
  });
  return true;
}
