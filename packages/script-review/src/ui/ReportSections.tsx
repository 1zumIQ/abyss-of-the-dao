'use client';

import { useId, useMemo, type ReactNode } from 'react';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { SafeMarkdown } from '@daoyuan/registry/ui/SafeMarkdown';
import type { ScriptReviewFailureDataV1 } from '@daoyuan/script-review/domain/attempt';
import type { ScriptReviewAgentRouting } from '@daoyuan/script-review/domain/report';
import type {
  ScriptReviewReportBody,
  ScriptReviewStageRow,
} from '@daoyuan/script-review/domain/report-view';

import { CommentCard, NO_IMAGES } from './CommentCard';
import { scriptReviewMessages, scriptReviewQuestionLabels } from './messages';

type BodyProps = Readonly<{ body: ScriptReviewReportBody }>;

/** Routing scores in `[0, 1]`, never shown as percentages that read as calibrated probabilities. */
function useScoreFormat(): (score: number) => string {
  const { locale } = useLocale();
  return useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format, [locale]);
}

/** Recorded English text from the analysis, shown verbatim in every locale. */
function RecordedText({ text }: Readonly<{ text: string }>) {
  return <span lang="en">{text}</span>;
}

/** Names a script by its entry ID, after its author-written name when one is supplied. */
function ScriptIdentity({ entryId, name }: Readonly<{ entryId: string; name: string | null }>) {
  return (
    <>
      {name === null ? null : <><bdi>{name}</bdi>{' '}</>}
      <code className="c-mono">{entryId}</code>
    </>
  );
}

function Section({ heading, level = 3, children }: Readonly<{ heading: ReactNode; level?: 3 | 4; children: ReactNode }>) {
  const headingId = useId();
  const Heading = level === 3 ? 'h3' : 'h4';
  return (
    <section aria-labelledby={headingId} className="c-script-review__section">
      <Heading className={`c-script-review__heading c-script-review__heading--${level}`} id={headingId}>{heading}</Heading>
      {children}
    </section>
  );
}

export function FailureNotice({ failure }: Readonly<{ failure: ScriptReviewFailureDataV1 }>) {
  const t = useTranslations(scriptReviewMessages);
  return (
    <div className="c-workshop-notice" data-tone="error" role="alert">
      <p className="c-workshop-notice__title">{t('failure.title', { stage: t(`stage.${failure.stage}`) })}</p>
      <p className="c-workshop-notice__description"><RecordedText text={failure.safeMessage} /></p>
      <p className="c-workshop-notice__description">
        <code className="c-mono">{failure.code}</code>
        {' · '}
        {failure.retryable ? t('failure.retryable') : t('failure.notRetryable')}
      </p>
    </div>
  );
}

function StageOutcome({ row }: Readonly<{ row: ScriptReviewStageRow }>) {
  const t = useTranslations(scriptReviewMessages);
  return (
    <>
      {t(`stage.${row.stage}`)}: {t(`outcome.${row.outcome}`)}
      {row.detail === null ? null : <> · <RecordedText text={row.detail} /></>}
    </>
  );
}

/** Incomplete checks are never a clean result, and a bypass says no Agent reviewed the scripts. */
function CompletionNotice({ body }: BodyProps) {
  const t = useTranslations(scriptReviewMessages);
  const bypassed = body.agent.kind === 'bypassed';
  return (
    <div className="c-workshop-notice" data-tone={body.complete && !bypassed ? 'neutral' : 'warning'}>
      <p className="c-workshop-notice__title">{t(body.complete ? 'completion.complete' : 'completion.incomplete')}</p>
      {bypassed ? <p className="c-workshop-notice__description">{t('completion.agentBypassed')}</p> : null}
      {body.incompleteStages.length === 0 ? null : (
        <div className="c-workshop-notice__description">
          <p>{t('completion.incompleteList')}</p>
          <ul className="c-script-review__list">
            {body.incompleteStages.map((row) => <li key={row.stage}><StageOutcome row={row} /></li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

function RoutingExplanation({ routing }: Readonly<{ routing: ScriptReviewAgentRouting | null }>) {
  const t = useTranslations(scriptReviewMessages);
  const formatScore = useScoreFormat();
  if (routing === null) return <p>{t('routing.none')}</p>;
  switch (routing.kind) {
    case 'unclassified':
      return <p>{t('routing.unclassified')}</p>;
    case 'pre_agent_incomplete':
      return (
        <p>
          {t('routing.preAgentIncomplete', {
            score: formatScore(routing.bypassScore),
            threshold: formatScore(routing.threshold),
          })}
        </p>
      );
    case 'score_within_threshold':
      return (
        <p>
          {t('routing.scoreWithinThreshold', {
            score: formatScore(routing.bypassScore),
            threshold: formatScore(routing.threshold),
          })}
        </p>
      );
    case 'bypassed':
      // The bypass notice states its own recorded score, threshold and reason.
      return null;
  }
}

/** A bypass is a warning that no Agent read the scripts, never an Agent review. */
function AgentOutcome({ body }: BodyProps) {
  const t = useTranslations(scriptReviewMessages);
  const formatScore = useScoreFormat();
  const { agent } = body;
  switch (agent.kind) {
    case 'bypassed':
      return (
        <div className="c-workshop-notice" data-tone="warning">
          <p className="c-workshop-notice__title">{t('agent.bypassed')}</p>
          <p className="c-workshop-notice__description">
            {t('agent.bypassScore', { score: formatScore(agent.bypassScore), threshold: formatScore(agent.threshold) })}
          </p>
          <p className="c-workshop-notice__description">
            {t('agent.recordedReason')} <RecordedText text={agent.reason} />
          </p>
        </div>
      );
    case 'not_run':
      return (
        <div className="c-workshop-notice" data-tone="warning">
          <p className="c-workshop-notice__title">{t('agent.notRun')}</p>
          <p className="c-workshop-notice__description">
            {t('agent.recordedReason')} <RecordedText text={agent.reason} />
          </p>
          <div className="c-workshop-notice__description"><RoutingExplanation routing={body.routing} /></div>
        </div>
      );
    case 'ran':
      return (
        <>
          <p>{t('agent.ran')}</p>
          <div className="c-script-review__muted"><RoutingExplanation routing={body.routing} /></div>
          {body.overallReview === null ? null : (
            <Section heading={t('agent.overallReview')} level={4}>
              <SafeMarkdown
                allowedImageUrls={NO_IMAGES}
                fragmentIdPrefix={`script-review-${body.attemptId}-overall-`}
                source={body.overallReview}
              />
            </Section>
          )}
        </>
      );
  }
}

/** "No reported findings" appears only when every check finished. */
function Comments({ body }: BodyProps) {
  const t = useTranslations(scriptReviewMessages);
  return (
    <Section heading={t('comments.heading', { count: body.commentCount })}>
      {body.commentCount === 0 ? (
        <p>{body.complete ? t('comments.none') : t('comments.noneIncomplete')}</p>
      ) : body.scripts.map((script) => (
        <Section heading={<ScriptIdentity entryId={script.entryId} name={script.name} />} key={script.entryId} level={4}>
          <ol className="c-script-review__comments">
            {script.comments.map((comment) => (
              <li key={comment.index}><CommentCard attemptId={body.attemptId} comment={comment} /></li>
            ))}
          </ol>
        </Section>
      ))}
    </Section>
  );
}

/** Classifier probabilities are routing scores, kept apart from comments. */
function Classification({ body }: BodyProps) {
  const t = useTranslations(scriptReviewMessages);
  const formatScore = useScoreFormat();
  const { classification } = body;
  return (
    <Section heading={t('stage.classification')}>
      {classification === null ? <p>{t('classification.none')}</p> : (
        <>
          <p className="c-script-review__muted">
            {t('classification.note', {
              questionSetId: classification.questionSetId,
              score: formatScore(classification.bypassScore),
            })}
          </p>
          {classification.scripts.map((script) => (
            <table className="c-script-review__table" key={script.entryId}>
              <caption><ScriptIdentity entryId={script.entryId} name={script.name} /></caption>
              <thead>
                <tr>
                  <th scope="col">{t('classification.question')}</th>
                  <th scope="col">{t('classification.score')}</th>
                </tr>
              </thead>
              <tbody>
                {script.risks.map(({ questionId, probability }) => {
                  const label = scriptReviewQuestionLabels[questionId];
                  return (
                    <tr key={questionId}>
                      <td>{label === undefined ? <code className="c-mono">{questionId}</code> : t(label)}</td>
                      <td>{formatScore(probability)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ))}
        </>
      )}
    </Section>
  );
}

function Checks({ body }: BodyProps) {
  const t = useTranslations(scriptReviewMessages);
  return (
    <Section heading={t('checks.heading')}>
      <table className="c-script-review__table">
        <thead>
          <tr>
            <th scope="col">{t('checks.stage')}</th>
            <th scope="col">{t('checks.outcome')}</th>
            <th scope="col">{t('checks.detail')}</th>
          </tr>
        </thead>
        <tbody>
          {body.stages.map((row) => (
            <tr key={row.stage}>
              <td>{t(`stage.${row.stage}`)}</td>
              <td>{t(`outcome.${row.outcome}`)}</td>
              <td>{row.detail === null ? null : <RecordedText text={row.detail} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Section heading={t('limits.heading')} level={4}>
        <ul className="c-script-review__list">
          <li>{t('limits.source')}</li>
          <li>{t('limits.advisory')}</li>
          <li>{t('limits.snippets')}</li>
        </ul>
      </Section>
    </Section>
  );
}

function Fact({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <div className="c-facts__row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Details({ body }: BodyProps) {
  const t = useTranslations(scriptReviewMessages);
  const formatScore = useScoreFormat();
  const { configuration } = body;
  const list = (items: readonly Readonly<{ label: string; value: string }>[]) => items.length === 0
    ? t('details.none')
    : (
      <ul>
        {items.map(({ label, value }) => <li key={`${label} ${value}`}>{label} <code className="c-mono">{value}</code></li>)}
      </ul>
    );
  return (
    <details>
      <summary>{t('details.heading')}</summary>
      <dl className="c-facts">
        <Fact label={t('details.submission')}><code className="c-mono">{body.submissionId}</code></Fact>
        <Fact label={t('details.snapshot')}><code className="c-mono">{body.snapshotHash}</code></Fact>
        <Fact label={t('details.configuration')}>
          <code className="c-mono">{configuration.reviewConfigurationId}</code>
        </Fact>
        <Fact label={t('details.threshold')}>{formatScore(configuration.agentBypassThreshold)}</Fact>
        <Fact label={t('details.tools')}>
          {list(configuration.tools.map(({ name, version }) => ({ label: name, value: version })))}
        </Fact>
        <Fact label={t('details.models')}>
          {list(configuration.models.map(({ role, id }) => ({
            label: t(role === 'agent' ? 'stage.agent_review' : 'stage.classification'),
            value: id,
          })))}
        </Fact>
        <Fact label={t('details.references')}>
          {list(configuration.references.map(({ name, revision }) => ({ label: name, value: revision })))}
        </Fact>
      </dl>
    </details>
  );
}

/** A saved report: completion, Agent review, comments, classification, checks and provenance. */
export function ReportBody({ body }: BodyProps) {
  const t = useTranslations(scriptReviewMessages);
  return (
    <>
      <CompletionNotice body={body} />
      <Section heading={t('stage.agent_review')}><AgentOutcome body={body} /></Section>
      <Comments body={body} />
      <Classification body={body} />
      <Checks body={body} />
      <Details body={body} />
    </>
  );
}
