'use client';

import './report.css';

import { useId, type ReactNode } from 'react';

import { useTranslations } from '@daoyuan/i18n/react';
import {
  buildScriptReviewReportView,
  type ScriptReviewPresentationInput,
  type ScriptReviewReportView,
} from '@daoyuan/script-review/domain/report-view';

import { ChecksCard } from './ChecksCard';
import { scriptReviewMessages } from './messages';
import { ReportCard } from './ReportParts';
import { CommentRiskTally, FailureNotice, ReportMain } from './ReportSections';
import { RiskClassificationCard } from './RiskClassificationCard';

function PanelState({ view }: Readonly<{ view: ScriptReviewReportView }>) {
  const t = useTranslations(scriptReviewMessages);
  switch (view.state) {
    case 'no_attempt':
      return <p className="c-workshop-notice" data-tone="neutral">{t('state.noAttempt')}</p>;
    case 'pending':
    case 'running':
      return <p className="c-workshop-notice" role="status">{t(`state.${view.state}`)}</p>;
    case 'completed':
      return null;
    case 'failed':
      return (
        <>
          <FailureNotice failure={view.failure} />
          {view.body === null ? <p className="c-workshop-notice" data-tone="warning">{t('state.failedWithoutReport')}</p> : null}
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
 * The labelled analysis every state shares. Without a saved report it is one card; a report adds the `rail` of side cards beside
 * the main card, which then carries the comments' title. `notices` concern the
 * whole analysis, so they sit above the cards.
 */
export function ScriptReviewPanelFrame({
  children,
  notices = null,
  report = null,
}: Readonly<{
  children: ReactNode;
  notices?: ReactNode;
  report?: Readonly<{ rail: ReactNode; heading: string; meta: ReactNode }> | null;
}>) {
  const t = useTranslations(scriptReviewMessages);
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="c-script-review">
      {report === null ? null : <h2 className="c-script-review__title" id={headingId}>{t('panel.title')}</h2>}
      {notices === null ? null : <div className="c-script-review__notices">{notices}</div>}
      <div className="c-script-review__board">
        {report === null ? (
          <div className="c-workshop-overlay__card">
            <div className="c-workshop-overlay__header">
              <h2 className="c-workshop-overlay__card-title" id={headingId}>{t('panel.title')}</h2>
            </div>
            <div className="c-workshop-overlay__body c-scroll-region">{children}</div>
          </div>
        ) : (
          <>
            <div className="c-script-review__rail">{report.rail}</div>
            <ReportCard description={report.meta} heading={report.heading}>{children}</ReportCard>
          </>
        )}
      </div>
    </section>
  );
}

/**
 * One attempt's state, failure and formal report as the analysis cards.
 * `origin` follows the attempt line; `notices` and `footer` frame the report.
 */
export function ScriptReviewAnalysisReport({
  input,
  origin = null,
  notices = null,
  footer = null,
}: Readonly<{ input: ScriptReviewPresentationInput; origin?: ReactNode; notices?: ReactNode; footer?: ReactNode }>) {
  const t = useTranslations(scriptReviewMessages);
  const view = buildScriptReviewReportView(input);
  const body = view.state === 'completed' || view.state === 'failed' ? view.body : null;
  return (
    <ScriptReviewPanelFrame
      notices={notices}
      report={body === null ? null : {
        rail: <><RiskClassificationCard body={body} /><ChecksCard body={body} /></>,
        heading: t('comments.heading', { count: body.commentCount }),
        meta: <CommentRiskTally body={body} />,
      }}
    >
      {view.state === 'no_attempt' || body !== null ? null : (
        <p className="c-script-review__muted">
          {t('panel.attempt')} <code className="c-mono">{view.attemptId}</code>
        </p>
      )}
      {origin}
      <PanelState view={view} />
      {body === null ? null : <ReportMain body={body} />}
      {footer}
    </ScriptReviewPanelFrame>
  );
}
