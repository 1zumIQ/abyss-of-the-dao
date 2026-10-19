import { makeFetchTransport } from '@sentry/browser';
import * as Sentry from '@sentry/nextjs';

import {
  readWorkshopBrowserSentryDsn,
  readWorkshopFailureEnvironment,
  workshopFailureFingerprint,
  WORKSHOP_SENTRY_NORMALIZE_DEPTH,
  WORKSHOP_SENTRY_MAX_VALUE_LENGTH,
  type SanitizedWorkshopFailure,
} from '@/platform/observability';
import { setWorkshopClientRemoteReporter } from './index';
import {
  guardWorkshopBrowserTransport,
  sanitizeConsentedWorkshopBrowserSentryEvent,
} from './sentry-privacy';

export function initializeWorkshopBrowserObservability(
  configuredDsn: string | undefined,
  configuredEnvironment: string | undefined,
): boolean {
  const dsn = readWorkshopBrowserSentryDsn('true', configuredDsn);
  if (dsn === null) return false;
  const environment = readWorkshopFailureEnvironment({ DAOYUAN_ENVIRONMENT: configuredEnvironment });

  try {
    Sentry.init({
      dsn,
      environment,
      normalizeDepth: WORKSHOP_SENTRY_NORMALIZE_DEPTH,
      maxValueLength: WORKSHOP_SENTRY_MAX_VALUE_LENGTH,
      maxBreadcrumbs: 30,
      sendDefaultPii: false,
      sendClientReports: false,
      enableLogs: false,
      defaultIntegrations: false,
      transport: (options: Parameters<typeof makeFetchTransport>[0]) => (
        guardWorkshopBrowserTransport(makeFetchTransport(options))
      ),
      tracePropagationTargets: [],
      integrations: [
        Sentry.inboundFiltersIntegration(),
        Sentry.functionToStringIntegration(),
        Sentry.globalHandlersIntegration(),
        Sentry.linkedErrorsIntegration(),
        Sentry.extraErrorDataIntegration({ depth: WORKSHOP_SENTRY_NORMALIZE_DEPTH }),
        Sentry.httpContextIntegration(),
        Sentry.breadcrumbsIntegration({ console: false, dom: false, fetch: true, history: true, xhr: true, sentry: false }),
        Sentry.dedupeIntegration(),
      ],
      beforeSend: sanitizeConsentedWorkshopBrowserSentryEvent,
      beforeSendTransaction: () => null,
    });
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
  } catch {
    // Browser observability must never prevent application hydration.
    return false;
  }
}
