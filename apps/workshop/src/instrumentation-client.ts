import * as Sentry from '@sentry/nextjs';

import {
  readWorkshopBrowserSentryDsn,
  sanitizeWorkshopSentryEvent,
} from '@/platform/observability';

const dsn = readWorkshopBrowserSentryDsn(
  process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED,
  process.env.NEXT_PUBLIC_SENTRY_DSN,
);

if (dsn !== null) {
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
