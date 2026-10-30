'use client';

import './report.css';

import { useId } from 'react';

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

/**
 * Presents one submission's script analysis beside the human review: its
 * state, any failure and the formal report. Analysis is advisory, so nothing
 * here gates a decision. Submitted code and model output stay escaped text or
 * safe Markdown, and the panel imports no analysis runtime or credentials; the
 * page supplies the attempt and the report it read and verified.
 */
export function ScriptReviewReportPanel({ input }: Readonly<{ input: ScriptReviewPresentationInput }>) {
  const t = useTranslations(scriptReviewMessages);
  const headingId = useId();
  const view = buildScriptReviewReportView(input);
  return (
    <section aria-labelledby={headingId} className="c-script-review">
      <h2 className="c-script-review__title" id={headingId}>{t('panel.title')}</h2>
      <p className="c-script-review__muted">{t('panel.advisory')}</p>
      {view.state === 'no_attempt' ? null : (
        <p className="c-script-review__muted">
          {t('panel.attempt')} <code className="c-mono">{view.attemptId}</code>
        </p>
      )}
      <PanelState view={view} />
    </section>
  );
}
