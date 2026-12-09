'use client';

let initialized = false;
let loading: Promise<void> | null = null;
let starting = false;
let started = false;

/**
 * Keeps the Sentry SDK out of the browser entry: the consent store and the
 * app's bootstrap load only for an enabled deployment, and the SDK starts only
 * after the user opts in, including when consent arrives later or in another tab.
 * `loadInitializer` imports the app bootstrap and returns its initializer.
 */
export function loadConsentedBrowserSentry(
  deploymentEnabled: string | undefined,
  configuredDsn: string | undefined,
  loadInitializer: () => Promise<() => boolean>,
): void {
  if (deploymentEnabled !== 'true' || !configuredDsn || starting || started) return;
  starting = true;

  void import('@daoyuan/monitoring/error-reporting-preference').then((preference) => {
    started = true;
    const loadIfConsented = () => {
      if (!preference.readErrorReportingPreference().enabled || initialized || loading !== null) return;
      let skippedForNoConsent = false;
      // eslint-disable-next-line daoyuan-isolate/settled-isolate-state -- runs only in a browser document, which has no request lifetime.
      loading = loadInitializer()
        .then((initialize) => {
          if (!preference.readErrorReportingPreference().enabled) {
            skippedForNoConsent = true;
            return;
          }
          initialized = initialize();
        })
        .catch(() => {
          // Optional reporting must never affect application behavior.
        })
        .finally(() => {
          loading = null;
          if (skippedForNoConsent) loadIfConsented();
        });
    };

    preference.subscribeErrorReportingPreference(loadIfConsented);
    loadIfConsented();
  }).catch(() => {
    // Browser instrumentation must never prevent application hydration.
  }).finally(() => {
    starting = false;
  });
}
