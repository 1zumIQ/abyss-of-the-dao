'use client';

import { loadConsentedBrowserSentry } from '@daoyuan/monitoring/browser-sentry-loader';

export function loadWorkshopBrowserObservability(
  deploymentEnabled: string | undefined,
  configuredDsn: string | undefined,
  configuredEnvironment: string | undefined,
): void {
  loadConsentedBrowserSentry(deploymentEnabled, configuredDsn, () => import('./bootstrap').then(
    ({ initializeWorkshopBrowserObservability }) => () => (
      initializeWorkshopBrowserObservability(configuredDsn, configuredEnvironment)
    ),
  ));
}
