import * as Sentry from '@sentry/nextjs';

import {
  readWorkshopBrowserSentryDsn,
} from '@/platform/observability';
import { sanitizeConsentedWorkshopBrowserSentryEvent } from './sentry-privacy';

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
