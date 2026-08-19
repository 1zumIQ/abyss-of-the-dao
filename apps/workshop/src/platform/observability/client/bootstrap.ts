import * as Sentry from '@sentry/nextjs';

import {
  readWorkshopBrowserSentryDsn,
  sanitizeWorkshopSentryEvent,
} from '@/platform/observability';

export function initializeWorkshopBrowserObservability(
  configuredDsn: string | undefined,
): void {
  const dsn = readWorkshopBrowserSentryDsn('true', configuredDsn);
  if (dsn === null) return;

  try {
    Sentry.init({
      dsn,
      sendDefaultPii: false,
      sendClientReports: false,
      enableLogs: false,
      defaultIntegrations: false,
      tracePropagationTargets: [],
      integrations: [
        Sentry.inboundFiltersIntegration(),
        Sentry.functionToStringIntegration(),
        Sentry.globalHandlersIntegration(),
        Sentry.dedupeIntegration(),
      ],
      beforeSend: sanitizeWorkshopSentryEvent,
      beforeSendTransaction: () => null,
      beforeBreadcrumb: () => null,
    });
  } catch {
    // Browser observability must never prevent application hydration.
  }
}
