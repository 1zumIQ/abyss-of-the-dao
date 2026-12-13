import { loadConsentedBrowserSentry } from '@daoyuan/monitoring/browser-sentry-loader';

// The loader runs in every page's browser entry before hydration and loads no
// Effect; like a code-splitting loader, it only picks the bootstrap's export.
loadConsentedBrowserSentry(
  process.env.NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED,
  process.env.NEXT_PUBLIC_SENTRY_DSN,
  // oxlint-disable-next-line daoyuan-effect/no-promise-plumbing -- The pre-hydration Sentry loader stays free of Effect; this picks one export of a dynamic import.
  () => import('@/platform/observability/browser-sentry').then(
    ({ initializeWikiBrowserSentry }) => () => initializeWikiBrowserSentry(
      process.env.NEXT_PUBLIC_SENTRY_DSN,
      process.env.NEXT_PUBLIC_DAOYUAN_WIKI_ENVIRONMENT,
    ),
  ),
);
