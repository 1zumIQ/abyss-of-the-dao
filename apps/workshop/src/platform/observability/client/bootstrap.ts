import { makeFetchTransport } from '@sentry/browser';
import * as Sentry from '@sentry/nextjs';

import {
  readWorkshopBrowserSentryDsn,
} from '@/platform/observability';
import {
  guardWorkshopBrowserTransport,
  sanitizeConsentedWorkshopBrowserSentryEvent,
} from './sentry-privacy';

export function initializeWorkshopBrowserObservability(
  configuredDsn: string | undefined,
): boolean {
  const dsn = readWorkshopBrowserSentryDsn('true', configuredDsn);
  if (dsn === null) return false;

  try {
    Sentry.init({
      dsn,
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
    return true;
  } catch {
    // Browser observability must never prevent application hydration.
    return false;
  }
}
