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
  Sentry.init({
    dsn,
    sendDefaultPii: false,
    tracesSampleRate: 0,
    enableLogs: false,
    beforeSend: sanitizeWorkshopSentryEvent,
    beforeBreadcrumb: () => null,
  });
}
