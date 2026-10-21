import {
  captureConsentedBrowserSentryDelivery,
  initializeConsentedBrowserSentry,
} from '@daoyuan/monitoring/browser-sentry';
import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';
import * as Sentry from '@sentry/nextjs';

import {
  readWorkshopFailureEnvironment,
  sanitizeWorkshopSentryEvent,
  workshopFailureFingerprint,
  type SanitizedWorkshopFailure,
} from '@/platform/observability';
import { setWorkshopClientRemoteReporter } from '@/platform/observability/browser-reporter';

const DELIVERY_TIMEOUT_MS = 15_000;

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
      return captureConsentedBrowserSentryDelivery(Sentry.getClient(), () => {
        let eventId = '';
        captureWithWorkshopScope(failure, () => { eventId = Sentry.captureException(error); });
        return eventId;
      }, DELIVERY_TIMEOUT_MS);
    },
    reportWatermark(watermark) {
      captureWithWorkshopScope(watermark, () => (
        Sentry.captureMessage('Workshop client profile watermark', 'warning')
      ));
    },
  });
  return true;
}
