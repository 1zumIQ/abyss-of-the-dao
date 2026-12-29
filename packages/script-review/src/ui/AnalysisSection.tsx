'use client';

import * as Effect from 'effect/Effect';
import { useState, type ComponentType } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import type { ScriptReviewAvailableAnalysisView } from '@daoyuan/script-review/domain/analysis-view';
import { RefreshActionButton } from '@daoyuan/ui/refresh-action-button';

import type { ScriptReviewAnalysis } from './data/hooks';
import { DecisionRecord } from './DecisionRecord';
import { formatScriptReviewStageList } from './format';
import { scriptReviewMessages } from './messages';
import { ScriptReviewAnalysisReport, ScriptReviewPanelFrame } from './Panel';
import { RetryControls } from './RetryControls';
import { ScriptSourceProvider, type ScriptReviewSourceProps } from './ScriptSource';

export type { ScriptReviewSourceProps };

function ReloadAction({ reload }: Readonly<{ reload: () => Promise<unknown> }>) {
  const t = useTranslations(scriptReviewMessages);
  const [reloading, setReloading] = useState(false);
  return (
    <RefreshActionButton
      label={t('section.reload')}
      onClick={() => runPromise(Effect.gen(function* () {
        setReloading(true);
        yield* portStep(() => reload()).pipe(Effect.ensuring(Effect.sync(() => { setReloading(false); })));
      }))}
      pending={reloading}
      pendingLabel={t('section.reloading')}
      presentation="label"
    />
  );
}

function ReloadNotice({ message, reload, role }: Readonly<{
  message: string;
  reload: () => Promise<unknown>;
  role: 'alert' | 'status';
}>) {
  return (
    <div className="c-workshop-notice c-script-review__reload" data-tone="warning" role={role}>
      <p className="c-workshop-notice__description">{message}</p>
      <ReloadAction reload={reload} />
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
  scriptSource,
}: Readonly<{
  submissionId: string;
  analysis: ScriptReviewAnalysis;
  /** Reads a script's submitted text, so comments can show the lines around their code. */
  scriptSource?: ComponentType<ScriptReviewSourceProps>;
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
  const notices = stale || record ? <>{stale}{record}</> : null;
  if (view.state === 'unavailable') {
    return (
      <ScriptReviewPanelFrame notices={notices}>
        <p className="c-workshop-notice" data-tone="warning">{t('section.unavailable')}</p>
      </ScriptReviewPanelFrame>
    );
  }
  return (
    <ScriptSourceProvider source={scriptSource} submissionId={submissionId}>
      <ScriptReviewAnalysisReport
        footer={view.attempt === null ? (
          // Admission records the first attempt just after the submission commits; the view polls
          // for it a while, and this looks again once it has stopped.
          <ReloadAction reload={reload} />
        ) : view.retry === null ? null : (
          <RetryControls key={view.retry.afterAttemptId} reload={reload} retry={view.retry} submissionId={submissionId} />
        )}
        input={view}
        notices={notices}
        origin={view.attempt === null ? null : <AttemptOrigin attempt={view.attempt} />}
      />
    </ScriptSourceProvider>
  );
}
