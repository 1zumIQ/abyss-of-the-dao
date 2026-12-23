'use client';

import { diagnosticsUploadMessages } from '@daoyuan/ui/messages';
import { useTranslations } from '@daoyuan/i18n/react';
import type { BrowserFailureUpload } from '@daoyuan/monitoring/browser-failure-channel';
import {
  readErrorReportingPreference,
  subscribeErrorReportingPreference,
  writeErrorReportingPreference,
} from '@daoyuan/monitoring/error-reporting-preference';
import { Check, CircleAlert } from 'lucide-react';
import * as Effect from 'effect/Effect';
import { createContext, useContext, useEffect, useId, useState, type ReactNode } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';

import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { SettingsToggleRow } from '@daoyuan/ui/settings-toggle-row';

/** The delivery evidence of an upload, as Monitoring's failure channel reports it. */
export type DiagnosticsUploadOutcome = BrowserFailureUpload;

export type DiagnosticsUpload = () => Promise<DiagnosticsUploadOutcome>;

/** Whether this deployment can send diagnostics; false until an app says so. */
const DiagnosticsUploadAvailableContext = createContext(false);

/**
 * Declares, once near an app's root, whether its deployment can send
 * diagnostics. Failure surfaces below offer the upload switch only when it can.
 */
export function DiagnosticsUploadAvailability({ available, children }: Readonly<{
  available: boolean;
  children?: ReactNode;
}>) {
  return <DiagnosticsUploadAvailableContext.Provider value={available}>{children}</DiagnosticsUploadAvailableContext.Provider>;
}

/**
 * Error-screen shortcut to the origin-wide diagnostics opt-in that the settings
 * dialog also controls. Whenever reporting becomes enabled while the screen is
 * open, including on arrival, `upload` sends the failure in view; keep its
 * identity stable for one failure.
 */
export function DiagnosticsUploadSwitch({ upload }: Readonly<{ upload: DiagnosticsUpload }>) {
  const t = useTranslations(diagnosticsUploadMessages);
  const privacyId = useId();
  // `activation` counts enable transitions so re-enabling sends again.
  const [preference, setPreference] = useState({ enabled: false, storageAvailable: true, activation: 0 });
  const [outcome, setOutcome] = useState<Readonly<{
    upload: DiagnosticsUpload;
    activation: number;
    status: DiagnosticsUploadOutcome;
  }> | null>(null);

  useEffect(() => {
    const refresh = () => {
      const next = readErrorReportingPreference();
      setPreference((current) => ({
        ...next,
        activation: next.enabled && !current.enabled ? current.activation + 1 : current.activation,
      }));
    };
    refresh();
    return subscribeErrorReportingPreference(refresh);
  }, []);

  const { enabled, activation } = preference;
  useEffect(() => {
    if (!enabled) return;
    const sending = fork(portStep(() => upload()).pipe(
      // An upload that could not send shows as failed; the switch lets the user retry by enabling it again.
      // Its error may quote the failure it carried, so the console names only its kind.
      Effect.catch((error) => Effect.sync((): DiagnosticsUploadOutcome => {
        console.warn('The diagnostics upload did not complete.', { error: error instanceof Error ? error.name : typeof error });
        return 'failed';
      })),
      Effect.map((status) => { setOutcome({ upload, activation, status }); }),
    ));
    return () => { sending.interruptUnsafe(); };
  }, [activation, enabled, upload]);

  const status = !enabled
    ? preference.storageAvailable ? null : 'notSaved'
    : outcome?.upload === upload && outcome.activation === activation ? outcome.status : 'sending';

  return (
    <div className="c-diagnostics-upload">
      {/* The same row and switch as the settings dialog's error-reporting toggle. */}
      <SettingsToggleRow
        label={t('sendAutomatically')}
        description={t('sendsThisError')}
        checked={enabled}
        aria-describedby={privacyId}
        onCheckedChange={(checked) => { writeErrorReportingPreference(checked); }}
      />
      <p id={privacyId} className="c-diagnostics-upload__privacy">{t('reportContents')}</p>
      <p
        role="status"
        className={status === null ? 'sr-only' : 'c-diagnostics-upload__status'}
        data-state={status ?? undefined}
      >
        {status === 'sending' ? <LoadingIcon />
          : status === 'sent' || status === 'recorded' ? <Check aria-hidden="true" />
            : status === null ? null : <CircleAlert aria-hidden="true" />}
        {status === null ? null : t(status)}
      </p>
    </div>
  );
}

/** Whether the deployment can send diagnostics, as the nearest availability declares. */
export function useDiagnosticsUploadAvailable(): boolean {
  return useContext(DiagnosticsUploadAvailableContext);
}

/**
 * The upload switch for one failure a surface shows, when the deployment can
 * send diagnostics and the failure has an upload; otherwise nothing. Keep
 * `upload`'s identity stable for one failure. Content rendered by a host
 * outside the app's tree, such as a toast, passes the `available` its caller read.
 */
export function FailureUploadSwitch({ upload, available }: Readonly<{
  upload: DiagnosticsUpload | null | undefined;
  available?: boolean;
}>) {
  const declared = useContext(DiagnosticsUploadAvailableContext);
  return (available ?? declared) && upload ? <DiagnosticsUploadSwitch upload={upload} /> : null;
}
