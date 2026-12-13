'use client';

import { loadConsentedBrowserSentry } from '@daoyuan/monitoring/browser-sentry-loader';

export function loadWorkshopBrowserObservability(
  deploymentEnabled: string | undefined,
  configuredDsn: string | undefined,
  configuredEnvironment: string | undefined,
): void {
  // The loader runs in every page's browser entry before hydration and loads no
  // Effect; like a code-splitting loader, it only picks the bootstrap's export.
  // oxlint-disable-next-line daoyuan-effect/no-promise-plumbing -- The pre-hydration Sentry loader stays free of Effect; this picks one export of a dynamic import.
  loadConsentedBrowserSentry(deploymentEnabled, configuredDsn, () => import('./bootstrap').then(
    ({ initializeWorkshopBrowserObservability }) => () => (
      initializeWorkshopBrowserObservability(configuredDsn, configuredEnvironment)
    ),
  ));
}
