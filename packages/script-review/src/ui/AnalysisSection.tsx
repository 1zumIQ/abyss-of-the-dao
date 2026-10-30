'use client';

import { useState } from 'react';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import type { ScriptReviewAvailableAnalysisView } from '@daoyuan/script-review/domain/analysis-view';
import { RefreshActionButton } from '@daoyuan/ui/refresh-action-button';

import type { ScriptReviewAnalysis } from './data/hooks';
import { DecisionRecord } from './DecisionRecord';
import { formatScriptReviewStageList } from './format';
import { scriptReviewMessages } from './messages';
import { ScriptReviewAnalysisReport, ScriptReviewPanelFrame } from './Panel';
import { RetryControls } from './RetryControls';

function ReloadNotice({ message, reload, role }: Readonly<{
  message: string;
  reload: () => Promise<unknown>;
  role: 'alert' | 'status';
}>) {
  const t = useTranslations(scriptReviewMessages);
  const [reloading, setReloading] = useState(false);
  return (
    <div className="c-workshop-notice c-script-review__reload" data-tone="warning" role={role}>
      <p className="c-workshop-notice__description">{message}</p>
      <RefreshActionButton
        label={t('section.reload')}
        onClick={async () => {
          setReloading(true);
          try {
            await reload();
          } finally {
            setReloading(false);
          }
        }}
        pending={reloading}
        pendingLabel={t('section.reloading')}
        presentation="label"
      />
    </div>
  );
}

/** Says that an administrator started the attempt, and which tool stages it skips. */
function AttemptOrigin({ attempt }: Readonly<{ attempt: NonNullable<ScriptReviewAvailableAnalysisView['attempt']> }>) {
  const t = useTranslations(scriptReviewMessages);
  const { locale } = useLocale();
  const { origin } = attempt;
  if (origin.reason === 'initial') return null;
  return (
    <p className="c-script-review__muted">
      {origin.bypassedStages.length === 0
        ? t('origin.retry')
        : t('origin.retryBypassing', { stages: formatScriptReviewStageList(locale, origin.bypassedStages) })}
    </p>
  );
}

/**
 * One submission's advisory script analysis on its Review page: the evidence
 * an earlier decision recorded, the latest attempt and its report, and an
 * administrator's retry of a failed attempt. A scriptless submission has no
 * section. The App loads `analysis` with `useScriptReviewAnalysis`, so the
 * page can also send the view's token with a decision.
 */
export function ScriptReviewAnalysisSection({
  submissionId,
  analysis,
}: Readonly<{
  submissionId: string;
  analysis: ScriptReviewAnalysis;
}>) {
  const t = useTranslations(scriptReviewMessages);
  const { view, error, reload } = analysis;
  if (view === null) {
    return (
      <ScriptReviewPanelFrame>
        {error === null
          ? <p className="c-workshop-notice" role="status">{t('section.loading')}</p>
          : <ReloadNotice message={t('section.loadFailed')} reload={reload} role="alert" />}
      </ScriptReviewPanelFrame>
    );
  }
  if (view.state === 'not_applicable') return null;
  const stale = error === null ? null : <ReloadNotice message={t('section.stale')} reload={reload} role="status" />;
  const record = view.decisionRecord === null ? null : <DecisionRecord record={view.decisionRecord} />;
  if (view.state === 'unavailable') {
    return (
      <ScriptReviewPanelFrame>
        {stale}
        {record}
        <p className="c-workshop-notice" data-tone="warning">{t('section.unavailable')}</p>
      </ScriptReviewPanelFrame>
    );
  }
  return (
    <ScriptReviewPanelFrame>
      {stale}
      {record}
      <ScriptReviewAnalysisReport
        input={view}
        origin={view.attempt === null ? null : <AttemptOrigin attempt={view.attempt} />}
      />
      {view.retry === null ? null : (
        <RetryControls key={view.retry.afterAttemptId} reload={reload} retry={view.retry} submissionId={submissionId} />
      )}
    </ScriptReviewPanelFrame>
  );
}
