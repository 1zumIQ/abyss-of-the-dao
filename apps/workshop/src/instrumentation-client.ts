import { loadWorkshopBrowserObservability } from '@/platform/observability/client/loader';

loadWorkshopBrowserObservability(
  process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED,
  process.env.NEXT_PUBLIC_SENTRY_DSN,
  process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_ENVIRONMENT,
);
