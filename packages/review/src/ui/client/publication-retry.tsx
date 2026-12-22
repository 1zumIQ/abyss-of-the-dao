'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Button } from '@daoyuan/ui/button';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { RotateCcw } from 'lucide-react';

import { publicationRetryConfirmationPolicy } from './high-risk-policy';
import { usePublicationAttempt } from './publication-attempt';

type PublicationRetryProps = Readonly<{
  disabled?: boolean;
  /** Reloads a containing view the retry's own reload misses; rejects when it did not reload. */
  onProjectionRefresh?: () => void | Promise<unknown>;
  releasePublicationId: string;
  targetLabel: string;
  /**
   * `row` is a desk row's inline action: a small "Retry" named by its target, beside the row's
   * other actions, with the outcome on its own line under them.
   */
  variant?: 'default' | 'row';
}>;

const OUTCOME_KEYS = {
  failed: 'publicationretry.publicationRetryWasNotRegisteredRefreshTheStateAnd',
  committed: 'publicationretry.retryRegisteredPublicationContinuesFromCurrentProgress',
  stale: 'publicationretry.theLatestStateCouldNotBeLoadedReloadOnly',
  reloaded: 'publicationretry.publicationRetryRegisteredLatestStateReloaded',
} as const;

export function PublicationRetry({
  disabled = false,
  onProjectionRefresh,
  releasePublicationId,
  targetLabel,
  variant = 'default',
}: PublicationRetryProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const { confirmation, feedback, status, trigger } = usePublicationAttempt({
    disabled, onProjectionRefresh, outcomeKeys: OUTCOME_KEYS, releasePublicationId,
  });
  const row = variant === 'row';
  const button = (
    <Button
      {...trigger}
      aria-label={row ? translateCopy('publicationretry.retryPublicationOf', { value1: targetLabel }) : undefined}
      size={row ? 'sm' : 'default'}
    >
      {status === 'pending' ? (
        <LoadingIcon data-icon="inline-start" />
      ) : row ? null : (
        <RotateCcw aria-hidden="true" data-icon="inline-start" />
      )}
      {status === 'pending'
        ? translateCopy("publicationretry.registeringRetry")
        : status === 'committed'
          ? translateCopy("publicationretry.publicationRetryRegistered")
          : row ? translateCopy('publicationretry.retry') : translateCopy("publicationretry.retryPublication")}
    </Button>
  );

  return (
    <>
      {row ? (
        <>
          {button}
          {feedback ? <div className="c-review-desk__retry-feedback">{feedback}</div> : null}
        </>
      ) : (
        <div className="c-review-actions">
          {button}
          {feedback}
        </div>
      )}
      {confirmation(publicationRetryConfirmationPolicy(targetLabel, locale))}
    </>
  );
}
