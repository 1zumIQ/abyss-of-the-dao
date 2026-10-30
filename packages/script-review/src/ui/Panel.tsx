'use client';

import './report.css';

import { useId, type ReactNode } from 'react';

import { useTranslations } from '@daoyuan/i18n/react';
import {
  buildScriptReviewReportView,
  type ScriptReviewPresentationInput,
  type ScriptReviewReportView,
} from '@daoyuan/script-review/domain/report-view';

import { scriptReviewMessages } from './messages';
import { FailureNotice, ReportBody } from './ReportSections';

function PanelState({ view }: Readonly<{ view: ScriptReviewReportView }>) {
  const t = useTranslations(scriptReviewMessages);
  switch (view.state) {
    case 'no_attempt':
      return <p className="c-workshop-notice" data-tone="neutral">{t('state.noAttempt')}</p>;
    case 'pending':
    case 'running':
      return <p className="c-workshop-notice" role="status">{t(`state.${view.state}`)}</p>;
    case 'completed':
      return <ReportBody body={view.body} />;
    case 'failed':
      return (
        <>
          <FailureNotice failure={view.failure} />
          {view.body === null
            ? <p className="c-workshop-notice" data-tone="warning">{t('state.failedWithoutReport')}</p>
            : <ReportBody body={view.body} />}
        </>
      );
    case 'unavailable':
      return (
        <>
          {view.failure === null ? null : <FailureNotice failure={view.failure} />}
          <p className="c-workshop-notice" data-tone="warning">{t('state.unavailable')}</p>
        </>
      );
  }
}

/** The one labelled panel every analysis state shares, with its advisory note. */
export function ScriptReviewPanelFrame({ children }: Readonly<{ children: ReactNode }>) {
  const t = useTranslations(scriptReviewMessages);
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="c-panel c-script-review">
      <div className="c-panel__head">
        <h2 className="c-panel__title" id={headingId}>{t('panel.title')}</h2>
      </div>
      <div className="c-panel__body c-script-review__body">
        <p className="c-script-review__muted">{t('panel.advisory')}</p>
        {children}
      </div>
    </section>
  );
}

/** One attempt's state, failure and formal report; `origin` follows the attempt line. */
export function ScriptReviewAnalysisReport({
  input,
  origin = null,
}: Readonly<{ input: ScriptReviewPresentationInput; origin?: ReactNode }>) {
  const t = useTranslations(scriptReviewMessages);
  const view = buildScriptReviewReportView(input);
  return (
    <>
      {view.state === 'no_attempt' ? null : (
        <p className="c-script-review__muted">
          {t('panel.attempt')} <code className="c-mono">{view.attemptId}</code>
        </p>
      )}
      {origin}
      <PanelState view={view} />
    </>
  );
}
