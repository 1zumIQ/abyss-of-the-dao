'use client';
import { translate } from '@daoyuan/i18n/core';


import { messages } from '@/modules/authoring/ui/editor/messages';


import { useCallback, useEffect, useRef, useState } from 'react';
import useSWR from 'swr';

import type { WorkshopAuthorValidationRunTransportV1 } from '@/modules/validation/domain';

import {
  isRetryableWorkshopDataError,
  isWorkshopDataPaused,
  shouldWithdrawWorkshopData,
  WorkshopDataError,
} from '@daoyuan/workshop-client/data';

import {
  getDraftDiff,
  getValidationRun,
} from '../../api/release';
import {
  VALIDATION_POLL_MAX_ERRORS,
  validationPollDelay,
} from './validation-polling';
import { authoringDataKeys } from '../../data-keys';

export function useDraftDiffProjection(
  draftId: string,
  revision: number | null,
) {

  const state = useSWR(
    revision === null ? null : authoringDataKeys.draftDiff(draftId, revision),
    async () => {
      const diff = await getDraftDiff(draftId);
      if (diff.revision !== revision) {
        throw new WorkshopDataError(
          'decode',
          translate(messages, 'en', "usedraftdiffprojection.theDraftVersionForTheVersionDiffHasChanged"),
          200,
        );
      }
      return diff;
    },
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
    },
  );
  return {
    ...state,
    data: shouldWithdrawWorkshopData(state.error) ? undefined : state.data,
  };
}

export function useValidationRunPolling(
  draftId: string,
  validationRunId: string | null,
  onUpdate?: (run: WorkshopAuthorValidationRunTransportV1) => void,
) {
  const [pollState, setPollState] = useState(() => ({
    validationRunId,
    attempt: 0,
    consecutiveErrors: 0,
  }));
  const attempt = pollState.validationRunId === validationRunId
    ? pollState.attempt
    : 0;
  const consecutiveErrors = pollState.validationRunId === validationRunId
    ? pollState.consecutiveErrors
    : 0;
  // Poll responses repeat while a run stays queued/running; owners only need
  // to hear about identity or progress transitions, not every identical tick.
  const lastNotified = useRef<WorkshopAuthorValidationRunTransportV1 | null>(null);
  const retryOwner = useRef<string | null>(null);
  useEffect(() => {
    retryOwner.current = validationRunId;
    return () => { retryOwner.current = null; };
  }, [validationRunId]);

  const state = useSWR(
    validationRunId
      ? authoringDataKeys.validationRun(draftId, validationRunId)
      : null,
    () => getValidationRun(validationRunId!),
    {
      revalidateOnMount: false,
      shouldRetryOnError: isRetryableWorkshopDataError,
      onErrorRetry(error, _key, _configuration, revalidate, context) {
        if (
          !isRetryableWorkshopDataError(error)
          || context.retryCount >= VALIDATION_POLL_MAX_ERRORS
        ) {
          return;
        }
        const delay = validationPollDelay(context.retryCount);
        // A paused tab (hidden document / offline) must reschedule instead of
        // dropping the retry: SWR's interval skips revalidating while the
        // cache holds an error, so a dropped retry here would stall polling
        // silently until a manual reload.
        const attemptRevalidate = () => {
          if (retryOwner.current !== validationRunId) return;
          if (isWorkshopDataPaused()) {
            window.setTimeout(attemptRevalidate, delay);
            return;
          }
          void revalidate({ retryCount: context.retryCount });
        };
        window.setTimeout(attemptRevalidate, delay);
      },
      refreshInterval: (run) => (
        validationRunId
        && consecutiveErrors < VALIDATION_POLL_MAX_ERRORS
        && (
          run === undefined
          || run.status === 'queued'
          || run.status === 'running'
        )
          ? validationPollDelay(attempt)
          : 0
      ),
      onSuccess(run) {
        setPollState((current) => {
          const active = current.validationRunId === validationRunId
            ? current
            : { validationRunId, attempt: 0, consecutiveErrors: 0 };
          return {
            validationRunId,
            attempt: run.status === 'queued' || run.status === 'running'
              ? active.attempt + 1
              : active.attempt,
            consecutiveErrors: 0,
          };
        });
        const previous = lastNotified.current;
        if (
          previous?.validationRunId !== run.validationRunId
          || previous?.status !== run.status
        ) {
          lastNotified.current = run;
          onUpdate?.(run);
        }
      },
      onError() {
        setPollState((current) => {
          const active = current.validationRunId === validationRunId
            ? current
            : { validationRunId, attempt: 0, consecutiveErrors: 0 };
          return {
            validationRunId,
            attempt: active.attempt + 1,
            consecutiveErrors: active.consecutiveErrors + 1,
          };
        });
      },
    },
  );

  const { mutate: mutateRun } = state;
  const retry = useCallback(() => {
    setPollState({
      validationRunId,
      attempt: 0,
      consecutiveErrors: 0,
    });
    void mutateRun();
  }, [mutateRun, validationRunId]);

  return {
    ...state,
    data: shouldWithdrawWorkshopData(state.error) ? undefined : state.data,
    stopped: (
      consecutiveErrors >= VALIDATION_POLL_MAX_ERRORS
      || (
        state.error !== undefined
        && !isRetryableWorkshopDataError(state.error)
      )
    ),
    retry,
  };
}
