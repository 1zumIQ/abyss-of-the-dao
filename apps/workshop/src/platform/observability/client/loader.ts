'use client';

export function loadWorkshopBrowserObservability(
  enabled: string | undefined,
  configuredDsn: string | undefined,
): void {
  if (enabled !== 'true') return;

  void import('./bootstrap')
    .then(({ initializeWorkshopBrowserObservability }) => {
      initializeWorkshopBrowserObservability(configuredDsn);
    })
    .catch(() => {
      // Browser observability must never prevent application hydration.
    });
}
