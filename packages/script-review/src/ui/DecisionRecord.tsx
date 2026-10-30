'use client';

import { useId, useMemo } from 'react';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import type { ScriptReviewAttemptStatus } from '@daoyuan/script-review/domain/attempt';
import type {
  ScriptReviewDecisionAnalysisState,
  ScriptReviewDecisionRecord,
  ScriptReviewShownState,
} from '@daoyuan/script-review/domain/decision-evidence';

import { scriptReviewIntlLocale } from './format';
import { scriptReviewMessages } from './messages';

/**
 * The random tail of a UUIDv7 attempt ID: its leading characters are a
 * timestamp that attempts started close together share.
 */
function shortAttemptId(attemptId: string): string {
  return `…${attemptId.slice(-12)}`;
}

function AttemptState({ attemptId, status }: Readonly<{ attemptId: string; status: ScriptReviewAttemptStatus }>) {
  const t = useTranslations(scriptReviewMessages);
  return (
    <>
      {t('record.attempt')} <code className="c-mono" title={attemptId}>{shortAttemptId(attemptId)}</code>
      {' · '}
      {t(`attemptStatus.${status}`)}
    </>
  );
}

function ShownState({ state }: Readonly<{ state: ScriptReviewShownState }>) {
  const t = useTranslations(scriptReviewMessages);
  switch (state.kind) {
    case 'not_shown':
      return t('record.notShown');
    case 'no_attempt':
      return t('record.noAttempt');
    case 'unavailable':
      return t('record.shownUnavailable');
    case 'attempt':
      return (
        <>
          <AttemptState attemptId={state.attemptId} status={state.status} />
          {' · '}
          {t(`record.report.${state.report}`)}
        </>
      );
  }
}

function DecisionState({ state }: Readonly<{ state: ScriptReviewDecisionAnalysisState }>) {
  const t = useTranslations(scriptReviewMessages);
  switch (state.kind) {
    case 'no_attempt':
      return t('record.noAttempt');
    case 'unavailable':
      return t('record.atDecisionUnavailable');
    case 'attempt':
      return <AttemptState attemptId={state.attemptId} status={state.status} />;
  }
}

/**
 * The advisory evidence a human Review decision saved: the analysis view the
 * reviewer decided with and the latest attempt when it committed. Later
 * analysis never changes it.
 */
export function DecisionRecord({ record }: Readonly<{ record: ScriptReviewDecisionRecord }>) {
  const t = useTranslations(scriptReviewMessages);
  const { locale } = useLocale();
  const headingId = useId();
  const recordedAt = useMemo(() => new Intl.DateTimeFormat(scriptReviewIntlLocale(locale), {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(record.recordedAt)), [locale, record.recordedAt]);
  return (
    <section aria-labelledby={headingId} className="c-script-review__record">
      <h3 className="c-script-review__heading c-script-review__heading--3" id={headingId}>{t('record.heading')}</h3>
      <p className="c-script-review__muted">{t('record.note')}</p>
      <dl className="c-facts">
        <div className="c-facts__row">
          <dt>{t('record.shown')}</dt>
          <dd><ShownState state={record.shown} /></dd>
        </div>
        <div className="c-facts__row">
          <dt>{t('record.atDecision')}</dt>
          <dd><DecisionState state={record.atDecision} /></dd>
        </div>
        <div className="c-facts__row">
          <dt>{t('record.recordedAt')}</dt>
          <dd><time dateTime={record.recordedAt}>{recordedAt}</time></dd>
        </div>
      </dl>
    </section>
  );
}
