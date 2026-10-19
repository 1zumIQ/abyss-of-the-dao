import { makeFetchTransport } from '@sentry/browser';
import * as Sentry from '@sentry/nextjs';

import {
  readWorkshopBrowserSentryDsn,
  readWorkshopFailureEnvironment,
  workshopFailureFingerprint,
  WORKSHOP_SENTRY_NORMALIZE_DEPTH,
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
        Sentry.dedupeIntegration(),
      ],
      beforeSend: sanitizeConsentedWorkshopBrowserSentryEvent,
      beforeSendTransaction: () => null,
      beforeBreadcrumb: () => null,
    });
    setWorkshopClientRemoteReporter((failure, error) => {
      Sentry.withScope((scope) => {
        scope.setContext('workshop', { ...failure, environment });
        // The SDK deduplicates before beforeSend, so it needs the business grouping here.
        scope.setFingerprint(workshopFailureFingerprint(failure));
        if (error !== undefined) Sentry.captureException(error);
        else Sentry.captureMessage('Workshop client profile watermark', 'warning');
      });
    });
    return true;
  } catch {
    // Browser observability must never prevent application hydration.
    return false;
  }
}
