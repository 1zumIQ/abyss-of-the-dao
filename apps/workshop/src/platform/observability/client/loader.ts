'use client';

let initialized = false;
let loading: Promise<void> | null = null;
let starting = false;
let started = false;

export function loadWorkshopBrowserObservability(
  deploymentEnabled: string | undefined,
  configuredDsn: string | undefined,
  configuredEnvironment: string | undefined,
): void {
  if (deploymentEnabled !== 'true' || !configuredDsn || starting || started) return;
  starting = true;

  void import('./error-reporting-preference').then((preference) => {
    started = true;
    const loadIfConsented = () => {
      if (!preference.readWorkshopErrorReportingPreference().enabled || initialized || loading !== null) return;
      let skippedForNoConsent = false;
      loading = import('./bootstrap')
        .then(({ initializeWorkshopBrowserObservability }) => {
          if (!preference.readWorkshopErrorReportingPreference().enabled) {
            skippedForNoConsent = true;
            return;
          }
          initialized = initializeWorkshopBrowserObservability(configuredDsn, configuredEnvironment);
        })
        .catch(() => {
          // Optional reporting must never affect Workshop behavior.
        })
        .finally(() => {
          loading = null;
          if (skippedForNoConsent) loadIfConsented();
        });
    };

    preference.subscribeWorkshopErrorReportingPreference(loadIfConsented);
    loadIfConsented();
  }).catch(() => {
    // Browser instrumentation must never prevent application hydration.
  }).finally(() => {
    starting = false;
  });
}
