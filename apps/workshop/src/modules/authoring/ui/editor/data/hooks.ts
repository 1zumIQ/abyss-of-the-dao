'use client';

import { useEffect, useMemo, useState } from 'react';
import useSWR from 'swr';

import {
  isRetryableWorkshopDataError,
  isWorkshopDataPaused,
  shouldWithdrawWorkshopData,
  workshopDataKeys,
  WorkshopDataError,
} from '@/modules/client-data';
import {
  getDraftDiff,
  getDraftResolutionPreview,
  getValidationRun,
  searchRegistryTargets,
} from '../../api';
import type { DraftCoordinatorSnapshot } from '../../state';
import {
  VALIDATION_POLL_MAX_ERRORS,
  validationPollDelay,
} from './validation-polling';

const UNSAFE_PROJECTION_STATES = new Set([
  'dirty',
  'saving',
  'reconciling',
  'conflict',
]);

export function isDraftProjectionSafe(
  snapshot: DraftCoordinatorSnapshot,
): boolean {
  return !snapshot.blocked
    && snapshot.activeSection === null
    && Object.values(snapshot.sections).every((section) => (
      section.generation === section.savedGeneration
      && !UNSAFE_PROJECTION_STATES.has(section.state)
    ));
}

/** Primitive selector: repeated input while already dirty must not fan out. */
export function draftProjectionRevision(
  snapshot: DraftCoordinatorSnapshot,
): number | null {
  return isDraftProjectionSafe(snapshot) ? snapshot.revision : null;
}

export function useDraftDiffProjection(
  draftId: string,
  revision: number | null,
) {
  const state = useSWR(
    revision === null ? null : workshopDataKeys.draftDiff(draftId, revision),
    async () => {
      const diff = await getDraftDiff(draftId);
      if (diff.revision !== revision) {
        throw new WorkshopDataError(
          'decode',
          '版本差异对应的草稿版本已变化',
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

export function useDraftResolutionPreviewProjection(
  draftId: string,
  revision: number | null,
) {
  const state = useSWR(
    revision === null
      ? null
      : workshopDataKeys.draftResolutionPreview(draftId, revision),
    async () => {
      const preview = await getDraftResolutionPreview(draftId);
      if (preview.revision !== revision) {
        throw new WorkshopDataError(
          'decode',
          '依赖预览对应的草稿版本已变化',
          200,
        );
      }
      return preview;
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

function useDebouncedSearchQuery(query: string): string {
  const normalized = useMemo(
    () => query.normalize('NFC').trim(),
    [query],
  );
  const [debounced, setDebounced] = useState(normalized);
  useEffect(() => {
    if (normalized.length < 2) return undefined;
    const timeout = window.setTimeout(() => setDebounced(normalized), 280);
    return () => window.clearTimeout(timeout);
  }, [normalized]);
  return normalized.length >= 2 && debounced === normalized ? debounced : '';
}

export function useRegistryTargetSearch(query: string) {
  const debounced = useDebouncedSearchQuery(query);
  const state = useSWR(
    debounced.length >= 2
      ? workshopDataKeys.registryTargetSearch(debounced)
      : null,
    () => searchRegistryTargets(debounced),
    { keepPreviousData: false },
  );
  return {
    ...state,
    data: shouldWithdrawWorkshopData(state.error) ? undefined : state.data,
    normalizedQuery: debounced,
  };
}

export function useValidationRunPolling(
  draftId: string,
  validationRunId: string | null,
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

  const state = useSWR(
    validationRunId
      ? workshopDataKeys.validationRun(draftId, validationRunId)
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
        window.setTimeout(() => {
          if (!isWorkshopDataPaused()) {
            void revalidate({ retryCount: context.retryCount });
          }
        }, delay);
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
    retry() {
      setPollState({
        validationRunId,
        attempt: 0,
        consecutiveErrors: 0,
      });
      void state.mutate();
    },
  };
}
