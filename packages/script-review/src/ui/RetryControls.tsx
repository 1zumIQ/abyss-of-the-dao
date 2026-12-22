'use client';

import * as Effect from 'effect/Effect';
import { useId, useRef, useState } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import type { ScriptReviewAvailableAnalysisView } from '@daoyuan/script-review/domain/analysis-view';
import { SCRIPT_REVIEW_TOOL_STAGES, type ScriptReviewToolStage } from '@daoyuan/script-review/domain/attempt';
import {
  scriptReviewRetryApiPath,
  scriptReviewRetryCommandSchemaV1,
  scriptReviewRetryResponseSchemaV1,
} from '@daoyuan/script-review/domain/transport';
import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import type { WorkshopRequestReport } from '@daoyuan/workshop-client/data';
import {
  presentWorkshopMutationFailure,
  refreshWorkshopProjection,
  sendWorkshopMutation,
  workshopMutationFailureDetails,
  WorkshopMutationError,
} from '@daoyuan/workshop-client/shell/client-http';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { HighRiskConfirmDialog } from '@daoyuan/workshop-client/shell/HighRiskConfirmDialog';
import {
  useWorkshopClientRequestId,
  useWorkshopCommand,
} from '@daoyuan/workshop-client/shell/use-workshop-command';

import { formatScriptReviewStageList } from './format';
import { scriptReviewMessages } from './messages';

const RETRY_SCRIPT_REVIEW: WorkshopRequestReport = { subsystem: 'script_review', operation: 'retry_script_review' };

type ScriptReviewRetryOffer = NonNullable<ScriptReviewAvailableAnalysisView['retry']>;

/** Another retry was admitted first, or the latest attempt is no longer the one retried. */
function isRetryConflict(error: unknown): boolean {
  return error instanceof WorkshopMutationError && error.status === 409 && error.code === 'SCRIPT_REVIEW_RETRY_CONFLICT';
}

/**
 * An administrator's retry of the latest failed analysis attempt, plainly or
 * skipping tool stages. The client request ID becomes the new attempt's ID:
 * it is kept while an outcome is unknown, so resubmitting replays the same
 * retry, and replaced after a definitive failure.
 */
export function RetryControls({
  submissionId,
  retry,
  reload,
}: Readonly<{
  submissionId: string;
  retry: ScriptReviewRetryOffer;
  reload: () => Promise<unknown>;
}>) {
  const t = useTranslations(scriptReviewMessages);
  const { locale } = useLocale();
  const headingId = useId();
  const confirmationTrigger = useRef<HTMLButtonElement>(null);
  const requestId = useWorkshopClientRequestId();
  const command = useWorkshopCommand<'retry'>({ refreshProjections: reload });
  const { state } = command;
  const [selected, setSelected] = useState<ReadonlySet<ScriptReviewToolStage>>(() => new Set(retry.failedStages));
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const pending = state.status === 'pending';
  const locked = pending || state.status === 'committed';
  const bypassedStages = SCRIPT_REVIEW_TOOL_STAGES.filter((stage) => selected.has(stage));

  function submit(stages: readonly ScriptReviewToolStage[]): Promise<void> {
    return runPromise(Effect.gen(function* () {
      const outcome = yield* portStep(() => command.submit('retry', () => sendWorkshopMutation({
        report: RETRY_SCRIPT_REVIEW,
        pathname: scriptReviewRetryApiPath(submissionId),
        body: scriptReviewRetryCommandSchemaV1.parse({
          schemaVersion: 1,
          data: {
            clientRequestId: requestId.clientRequestId,
            afterAttemptId: retry.afterAttemptId,
            bypassedStages: stages,
          },
        }),
        responseSchema: scriptReviewRetryResponseSchemaV1,
        operationLabel: 'Script analysis retry',
      })));
      requestId.settle(outcome);
      if (outcome.status === 'failed' && isRetryConflict(outcome.error)) yield* portStep(() => refreshWorkshopProjection(reload));
    }));
  }

  function toggle(stage: ScriptReviewToolStage, checked: boolean): void {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(stage);
      else next.delete(stage);
      return next;
    });
  }

  function presentMessage(): string | null {
    switch (state.status) {
      case 'idle':
      case 'pending':
        return null;
      case 'committed':
        return t('retry.committed');
      case 'failed':
        return isRetryConflict(state.error)
          ? t('retry.conflict')
          : presentWorkshopMutationFailure(state.error, t('retry.failed'), locale);
    }
  }

  const message = presentMessage();
  const failure = state.status === 'failed' && !isRetryConflict(state.error)
    ? workshopMutationFailureDetails(state.error, RETRY_SCRIPT_REVIEW)
    : null;

  return (
    <section aria-labelledby={headingId} className="c-script-review__retry">
      <h3 className="c-script-review__heading c-script-review__heading--3" id={headingId}>{t('retry.heading')}</h3>
      <p className="c-script-review__muted">{t('retry.description')}</p>
      <div className="c-script-review__actions">
        <Button disabled={locked} onClick={() => { void submit([]); }} type="button">
          {pending ? <LoadingIcon data-icon="inline-start" /> : null}
          {pending ? t('retry.pending') : t('retry.action')}
        </Button>
      </div>
      <fieldset className="c-script-review__stages" disabled={locked}>
        <legend className="c-script-review__legend">{t('retry.bypassLegend')}</legend>
        <p className="c-script-review__muted">{t('retry.bypassDescription')}</p>
        {SCRIPT_REVIEW_TOOL_STAGES.map((stage) => (
          <label className="c-script-review__stage" key={stage}>
            <Checkbox
              checked={selected.has(stage)}
              disabled={locked}
              onCheckedChange={(checked) => toggle(stage, checked === true)}
            />
            <span>{t(`stage.${stage}`)}</span>
          </label>
        ))}
        <div className="c-script-review__actions">
          <Button
            disabled={locked || bypassedStages.length === 0}
            onClick={() => setConfirmationOpen(true)}
            ref={confirmationTrigger}
            type="button"
            variant="outline"
          >
            {t('retry.bypassAction')}
          </Button>
        </div>
      </fieldset>
      {message === null ? null : (
        <p
          className="c-feedback-text"
          data-tone={state.status === 'failed' ? 'error' : 'success'}
          role={state.status === 'failed' ? 'alert' : 'status'}
        >
          {message}
        </p>
      )}
      {failure ? <FailureDetails {...failure} /> : null}
      <HighRiskConfirmDialog
        busy={pending}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          confirmationTrigger.current?.focus();
        }}
        onConfirm={() => {
          setConfirmationOpen(false);
          void submit(bypassedStages);
        }}
        onOpenChange={(open) => { if (!pending) setConfirmationOpen(open); }}
        open={confirmationOpen && bypassedStages.length > 0}
        policy={{
          title: t('retry.confirmTitle'),
          confirmLabel: t('retry.confirmLabel'),
          targetLabel: t('retry.confirmTarget', {
            attemptId: retry.afterAttemptId,
            stages: formatScriptReviewStageList(locale, bypassedStages),
          }),
          consequence: t('retry.confirmConsequence'),
          irreversibility: t('retry.confirmIrreversible'),
        }}
      />
    </section>
  );
}
