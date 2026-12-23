'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Button } from '@daoyuan/ui/button';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { RotateCcw } from 'lucide-react';

import { publicationRecoveryConfirmationPolicy } from './high-risk-policy';
import { usePublicationAttempt } from './publication-attempt';

type PublicationRecoveryProps = Readonly<{
  disabled?: boolean;
  releasePublicationId: string;
  /** The failed, non-retryable attempt this recovery acknowledges. */
  terminalAttemptId: string;
  targetLabel: string;
}>;

const OUTCOME_KEYS = {
  failed: 'publicationrecovery.publicationWasNotRestartedRefreshTheStateAnd',
  committed: 'publicationrecovery.publicationRunsAgainFromTheApprovedVersion',
  stale: 'publicationrecovery.theLatestStateCouldNotBeLoadedReloadOnly',
  reloaded: 'publicationrecovery.publicationRestartedLatestStateReloaded',
} as const;

/**
 * Restarts an approved version whose latest attempt failed for good. The new
 * attempt re-runs every check from the frozen plan; the failure stays on record.
 */
export function PublicationRecovery({
  disabled = false,
  releasePublicationId,
  terminalAttemptId,
  targetLabel,
}: PublicationRecoveryProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const { confirmation, feedback, status, trigger } = usePublicationAttempt({
    disabled, outcomeKeys: OUTCOME_KEYS, releasePublicationId, terminalAttemptId,
  });
  return (
    <>
      <p className="c-feedback-text">{translateCopy('publicationrecovery.thisFailureWontClearOnItsOwn')}</p>
      <div className="c-review-actions">
        <Button {...trigger}>
          {status === 'pending'
            ? <LoadingIcon data-icon="inline-start" />
            : <RotateCcw aria-hidden="true" data-icon="inline-start" />}
          {status === 'pending'
            ? translateCopy('publicationrecovery.restarting')
            : status === 'committed'
              ? translateCopy('publicationrecovery.publicationRestarted')
              : translateCopy('publicationrecovery.restartPublication')}
        </Button>
        {feedback}
      </div>
      {confirmation(publicationRecoveryConfirmationPolicy(targetLabel, locale))}
    </>
  );
}
