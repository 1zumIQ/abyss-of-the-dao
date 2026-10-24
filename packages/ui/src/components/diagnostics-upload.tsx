'use client';

import { defineMessages } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';
import {
  readErrorReportingPreference,
  subscribeErrorReportingPreference,
  writeErrorReportingPreference,
} from '@daoyuan/monitoring/error-reporting-preference';
import { Check, CircleAlert, LoaderCircle } from 'lucide-react';
import { useEffect, useId, useState } from 'react';

/**
 * The delivery evidence of an upload. `recorded`: the server already holds
 * this failure, so the browser sends nothing. `unavailable`: reporting could
 * not start in this browser. `unconfirmed`: sent, but no response confirmed it.
 */
export type DiagnosticsUploadOutcome = 'sent' | 'recorded' | 'failed' | 'unavailable' | 'unconfirmed';

type DiagnosticsUpload = () => Promise<DiagnosticsUploadOutcome>;

const diagnosticsUploadMessages = defineMessages({
  en: {
    sendAutomatically: 'Send diagnostics automatically',
    sendsThisError: 'Turning this on sends this error now, then sends future errors from this browser.',
    reportContents: 'Reports include error details, stack traces, browser and Tavern versions, and related settings or content excerpts, which may contain private content.',
    sending: 'Sending this error…',
    sent: 'This error was sent. Mention the diagnostic ID when you report the issue.',
    recorded: 'The server already recorded this error. Future errors from this browser will be sent.',
    failed: 'This error could not be sent. Copy the diagnostics instead.',
    unavailable: 'Reporting could not start in this browser, for example while offline or when blocked. Copy the diagnostics instead.',
    unconfirmed: 'This error was sent, but its delivery was not confirmed. Copy the diagnostics if you report the issue.',
    notSaved: 'Setting could not be saved. Reporting stays off on this page.',
  },
  zh: {
    sendAutomatically: '自动发送诊断信息',
    sendsThisError: '开启后将立即发送此错误，之后此浏览器中的错误也会自动发送。',
    reportContents: '报告包含错误详情、调用栈、浏览器和酒馆版本，以及相关设置或内容片段，这些片段可能包含私人内容。',
    sending: '正在发送此错误…',
    sent: '此错误已发送。反馈问题时请提供诊断 ID。',
    recorded: '服务器已记录此错误，之后此浏览器中的错误将自动发送。',
    failed: '未能发送此错误，请改为复制诊断信息。',
    unavailable: '此浏览器中无法启动错误报告（例如离线或被拦截），请改为复制诊断信息。',
    unconfirmed: '此错误已发送，但未确认送达。反馈问题时请附上诊断信息。',
    notSaved: '无法保存设置，当前页面不会发送报告。',
  },
});

/**
 * Error-screen shortcut to the origin-wide diagnostics opt-in that the settings
 * dialog also controls. Whenever reporting becomes enabled while the screen is
 * open, including on arrival, `upload` sends the failure in view; keep its
 * identity stable for one failure.
 */
export function DiagnosticsUploadSwitch({ upload }: Readonly<{ upload: DiagnosticsUpload }>) {
  const t = useTranslations(diagnosticsUploadMessages);
  const labelId = useId();
  const descriptionId = useId();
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
    let active = true;
    void Promise.resolve()
      .then(upload)
      .catch((): DiagnosticsUploadOutcome => 'failed')
      .then((status) => { if (active) setOutcome({ upload, activation, status }); });
    return () => { active = false; };
  }, [activation, enabled, upload]);

  const status = !enabled
    ? preference.storageAvailable ? null : 'notSaved'
    : outcome?.upload === upload && outcome.activation === activation ? outcome.status : 'sending';

  return (
    <div className="c-diagnostics-upload">
      <div className="c-diagnostics-upload__row">
        <div className="c-diagnostics-upload__text">
          <span id={labelId} className="c-diagnostics-upload__label">{t('sendAutomatically')}</span>
          <span id={descriptionId} className="c-diagnostics-upload__description">{t('sendsThisError')}</span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-labelledby={labelId}
          aria-describedby={`${descriptionId} ${privacyId}`}
          className="c-diagnostics-upload__switch"
          onClick={() => { writeErrorReportingPreference(!enabled); }}
        >
          <span className="c-diagnostics-upload__thumb" aria-hidden="true" />
        </button>
      </div>
      <p id={privacyId} className="c-diagnostics-upload__privacy">{t('reportContents')}</p>
      <p
        role="status"
        className={status === null ? 'sr-only' : 'c-diagnostics-upload__status'}
        data-state={status ?? undefined}
      >
        {status === 'sending' ? <LoaderCircle className="c-diagnostics-upload__spinner" aria-hidden="true" />
          : status === 'sent' || status === 'recorded' ? <Check aria-hidden="true" />
            : status === null ? null : <CircleAlert aria-hidden="true" />}
        {status === null ? null : t(status)}
      </p>
    </div>
  );
}
