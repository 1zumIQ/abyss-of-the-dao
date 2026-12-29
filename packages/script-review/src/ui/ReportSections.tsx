'use client';

import { type ReactNode } from 'react';

import { agentModelName } from '@daoyuan/agent-runtime/settings';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { DeferredMarkdown } from '@daoyuan/release-presentation/ui/DeferredMarkdown';
import type { ScriptReviewFailureDataV1 } from '@daoyuan/script-review/domain/attempt';
import { SCRIPT_REVIEW_RISK_LEVELS, type ScriptReviewAgentRouting } from '@daoyuan/script-review/domain/report';
import type { ScriptReviewReportBody } from '@daoyuan/script-review/domain/report-view';
import { Badge } from '@daoyuan/ui/badge';
import { CopyDiagnosticsButton } from '@daoyuan/ui/diagnostics';
import { formatWorkshopFailureDetails } from '@daoyuan/workshop-observability/support';

import { scriptReviewMessages } from './messages';
import { NO_IMAGES, RISK_BADGES, Section, useScoreFormat } from './ReportParts';
import { ScriptCodeReview } from './ScriptCodeReview';
import { presentScriptReviewFailure } from './failure-presentation';

type BodyProps = Readonly<{ body: ScriptReviewReportBody }>;

/**
 * The canonical report of a recorded analysis failure, then the stage's own
 * English diagnostic, which the record keeps safe to share. A server record
 * carries no browser error, so it is copied but never sent.
 */
function failureReport(failure: ScriptReviewFailureDataV1): string {
  return [
    formatWorkshopFailureDetails({
      operation: 'run_script_review_analysis',
      stage: failure.stage,
      reason: failure.retryable ? 'retryable' : 'not_retryable',
      code: failure.code,
    }),
    `Diagnostic: ${failure.safeMessage}`,
  ].join('\n');
}

export function FailureNotice({ failure }: Readonly<{ failure: ScriptReviewFailureDataV1 }>) {
  const t = useTranslations(scriptReviewMessages);
  const { locale } = useLocale();
  return (
    <div className="c-workshop-notice" data-tone="error" role="alert">
      <p className="c-workshop-notice__title">{t('failure.title', { stage: t(`stage.${failure.stage}`) })}</p>
      <p className="c-workshop-notice__description">{presentScriptReviewFailure(failure.code, locale)}</p>
      <p className="c-workshop-notice__description">
        <code className="c-mono">{failure.code}</code>
        {' · '}
        {failure.retryable ? t('failure.retryable') : t('failure.notRetryable')}
      </p>
      <CopyDiagnosticsButton label={t('details.copyDiagnostics')} report={failureReport(failure)} />
    </div>
  );
}

/** Incomplete checks are never a clean result. */
function IncompleteNotice({ body }: BodyProps) {
  const t = useTranslations(scriptReviewMessages);
  if (body.complete) return null;
  return (
    <div className="c-workshop-notice" data-tone="warning">
      <p className="c-workshop-notice__title">{t('completion.incomplete')}</p>
      {body.incompleteStages.length === 0 ? null : (
        <div className="c-workshop-notice__description">
          <p>{t('completion.incompleteList')}</p>
          <ul className="c-script-review__list">
            {body.incompleteStages.map((row) => <li key={row.stage}>{t(`stage.${row.stage}`)}: {t(`outcome.${row.outcome}`)}</li>)}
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
      // A bypass states its own recorded score and threshold, and never reaches this.
      return null;
  }
}

/** A bypass is a warning that no Agent read the scripts, never an Agent review; a review speaks for itself. */
function AgentOutcome({ body }: BodyProps) {
  const t = useTranslations(scriptReviewMessages);
  const formatScore = useScoreFormat();
  const { agent } = body;
  if (agent.kind === 'ran') return null;
  return (
    <Section heading={t('stage.agent_review')}>
      <div className="c-workshop-notice" data-tone="warning">
        {agent.kind === 'bypassed' ? (
          <>
            <p className="c-workshop-notice__title">{t('agent.bypassed')}</p>
            <p className="c-workshop-notice__description">
              {t('agent.bypassScore', { score: formatScore(agent.bypassScore), threshold: formatScore(agent.threshold) })}
            </p>
          </>
        ) : <p className="c-workshop-notice__title">{t('agent.notRun')}</p>}
        {agent.kind === 'not_run' ? <div className="c-workshop-notice__description"><RoutingExplanation routing={body.routing} /></div> : null}
      </div>
    </Section>
  );
}

/** "No findings" appears only when every check finished. */
function Comments({ body }: BodyProps) {
  const t = useTranslations(scriptReviewMessages);
  if (body.commentCount === 0) return <p>{body.complete ? t('comments.none') : t('comments.noneIncomplete')}</p>;
  return body.scripts.map((script) => (
    <ScriptCodeReview attemptId={body.attemptId} key={script.entryId} script={script} />
  ));
}

/** How many comments each risk level holds, beside the comments' title. */
export function CommentRiskTally({ body }: BodyProps) {
  const t = useTranslations(scriptReviewMessages);
  if (body.commentCount === 0) return null;
  const comments = body.scripts.flatMap((script) => script.comments);
  return (
    <div className="c-script-review__tally">
      {SCRIPT_REVIEW_RISK_LEVELS.map((level) => {
        const count = comments.filter(({ riskLevel }) => riskLevel === level).length;
        return count === 0 ? null : <Badge key={level} variant={RISK_BADGES[level]}>{count} {t(`risk.${level}`)}</Badge>;
      })}
    </div>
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
    <details className="c-disclosure">
      <summary>{t('details.heading')}</summary>
      <dl className="c-facts">
        <Fact label={t('panel.attempt')}><code className="c-mono">{body.attemptId}</code></Fact>
        <Fact label={t('details.submission')}><code className="c-mono">{body.submissionId}</code></Fact>
        <Fact label={t('details.snapshot')}><code className="c-mono">{body.snapshotHash}</code></Fact>
        <Fact label={t('details.configuration')}>
          <code className="c-mono">{configuration.reviewConfigurationId}</code>
        </Fact>
        {body.classification === null ? null : (
          <Fact label={t('details.questionSet')}><code className="c-mono">{body.classification.questionSetId}</code></Fact>
        )}
        <Fact label={t('details.threshold')}>
          {formatScore(configuration.agentBypassThreshold)}
          <small className="c-hint">{t('flow.scoreHelp')}</small>
        </Fact>
        <Fact label={t('details.tools')}>
          {list(configuration.tools.map(({ name, version }) => ({ label: name, value: version })))}
        </Fact>
        <Fact label={t('details.models')}>
          <ul>
            {configuration.models.map(({ role, id, resolvedIds }) => (
              <li key={role}>
                <code className="c-mono">{agentModelName(id)}</code>
                {/* A relay's alias, then the upstream models its provider reported answering. */}
                {resolvedIds === undefined ? null : <> → <code className="c-mono">{resolvedIds.join(', ')}</code></>}
              </li>
            ))}
          </ul>
        </Fact>
        <Fact label={t('details.references')}>
          {list(configuration.references.map(({ name, revision }) => ({ label: name, value: revision })))}
        </Fact>
      </dl>
      <CopyDiagnosticsButton label={t('details.copyDiagnostics')} report={[
        'DaoYuan script analysis report diagnostics',
        `attemptId: ${body.attemptId}`,
        ...body.stages.map((row) => `${row.stage}: ${row.outcome}${row.detail === null ? '' : ` — ${row.detail}`}`),
        ...(body.agent.kind === 'ran' ? [] : [`agent.${body.agent.kind}: ${body.agent.reason}`]),
      ].join('\n')} />
    </details>
  );
}

/** The saved report's main card: what is incomplete, the Agent's review, comments in their code and provenance. */
export function ReportMain({ body }: BodyProps) {
  const t = useTranslations(scriptReviewMessages);
  return (
    <>
      <IncompleteNotice body={body} />
      <AgentOutcome body={body} />
      {body.overallReview === null ? null : (
        <Section heading={t('agent.overallReview')}>
          <DeferredMarkdown
            allowedImageUrls={NO_IMAGES}
            fragmentIdPrefix={`script-review-${body.attemptId}-overall-`}
            source={body.overallReview}
          />
        </Section>
      )}
      <Comments body={body} />
      <Details body={body} />
    </>
  );
}
