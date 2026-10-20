import { initializeConsentedBrowserSentry } from '@daoyuan/monitoring/browser-sentry';
import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';
import * as Sentry from '@sentry/nextjs';

import {
  readWorkshopFailureEnvironment,
  sanitizeWorkshopSentryEvent,
  workshopFailureFingerprint,
  type SanitizedWorkshopFailure,
} from '@/platform/observability';
import { setWorkshopClientRemoteReporter } from './index';

export function initializeWorkshopBrowserObservability(
  configuredDsn: string | undefined,
  configuredEnvironment: string | undefined,
): boolean {
  const dsn = readEnabledSentryDsn('true', configuredDsn);
  if (dsn === null) return false;
  const environment = readWorkshopFailureEnvironment({ DAOYUAN_ENVIRONMENT: configuredEnvironment });
  if (!initializeConsentedBrowserSentry(Sentry, { dsn, environment, sanitize: sanitizeWorkshopSentryEvent })) return false;

  const captureWithWorkshopScope = (
    record: SanitizedWorkshopFailure,
    capture: () => void,
  ) => {
    Sentry.withScope((scope) => {
      scope.setContext('workshop', { ...record, environment });
      // The SDK deduplicates before beforeSend, so it needs the business grouping here.
      scope.setFingerprint(workshopFailureFingerprint(record));
      capture();
    });
  };
  setWorkshopClientRemoteReporter({
    reportFailure(failure, error) {
      captureWithWorkshopScope(failure, () => Sentry.captureException(error));
    },
    reportWatermark(watermark) {
      captureWithWorkshopScope(watermark, () => (
        Sentry.captureMessage('Workshop client profile watermark', 'warning')
      ));
    },
  });
  return true;
}
