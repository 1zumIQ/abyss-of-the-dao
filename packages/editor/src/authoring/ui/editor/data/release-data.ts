'use client';
import { translate } from '@daoyuan/i18n/core';


import { messages } from '../messages';


import { useCallback, useRef, useState } from 'react';
import useSWR from 'swr';
import * as Effect from 'effect/Effect';

import { useScopedEffect } from '@daoyuan/effect-kit/react';

import type { WorkshopAuthorValidationRunTransportV1 } from '@daoyuan/validation/domain';

import {
  isRetryableWorkshopDataError,
  isWorkshopDataPaused,
  shouldWithdrawWorkshopData,
  workshopDataMismatch,
} from '@daoyuan/workshop-client/data';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  getDraftDiff,
  getValidationRun,
} from '../../api/release';
import { authoring } from '../../api/request';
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
    () => runPromise(Effect.gen(function* () {
      const diff = yield* awaitPort(getDraftDiff(draftId));
      if (diff.revision !== revision) {
        return yield* Effect.fail(workshopDataMismatch(
          translate(messages, 'en', "usedraftdiffprojection.theDraftVersionForTheVersionDiffHasChanged"),
          authoring('get_draft_diff'),
        ));
      }
      return diff;
    })),
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
    },
  );
  const error: unknown = state.error;
  return {
    ...state,
    error,
    data: shouldWithdrawWorkshopData(error) ? undefined : state.data,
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

  const state = useSWR(
    validationRunId
      ? authoringDataKeys.validationRun(draftId, validationRunId)
      : null,
    () => getValidationRun(validationRunId!),
    {
      revalidateOnMount: false,
      // The poll below owns every read after the first and every retry.
      shouldRetryOnError: false,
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
  const run = state.data;
  const pollDelay = !validationRunId || consecutiveErrors >= VALIDATION_POLL_MAX_ERRORS
    ? null
    : state.error !== undefined
      // A failed read retries after its own backoff, while the run's progress
      // keeps the poll's.
      ? isRetryableWorkshopDataError(state.error) ? validationPollDelay(consecutiveErrors) : null
      : run === undefined || run.status === 'queued' || run.status === 'running'
        ? validationPollDelay(attempt)
        : null;
  // One read per delay while the run is in progress. A paused tab (hidden or
  // offline) waits another delay instead of dropping the read, so polling never
  // stalls silently. Each answer changes the poll state, which starts the next
  // wait; unmounting or another run interrupts it.
  useScopedEffect(() => {
    if (pollDelay === null) return Effect.void;
    const readWhenActive: Effect.Effect<void> = Effect.sleep(pollDelay).pipe(
      Effect.andThen(Effect.suspend(() => isWorkshopDataPaused()
        ? readWhenActive
        // SWR keeps a failed read as the hook's error and `onError` counts it.
        : Effect.tryPromise(() => mutateRun()).pipe(Effect.catch(() => Effect.void)))),
    );
    return readWhenActive;
  }, [attempt, consecutiveErrors, mutateRun, pollDelay, validationRunId]);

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
