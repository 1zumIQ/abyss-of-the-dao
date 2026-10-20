import { loadConsentedBrowserSentry } from '@daoyuan/monitoring/browser-sentry-loader';

loadConsentedBrowserSentry(
  process.env.NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED,
  process.env.NEXT_PUBLIC_SENTRY_DSN,
  () => import('@/platform/observability/browser-sentry').then(
    ({ initializeWikiBrowserSentry }) => () => initializeWikiBrowserSentry(
      process.env.NEXT_PUBLIC_SENTRY_DSN,
      process.env.NEXT_PUBLIC_DAOYUAN_WIKI_ENVIRONMENT,
    ),
  ),
);
