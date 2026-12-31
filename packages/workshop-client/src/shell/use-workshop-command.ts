'use client';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import { useRef, useState } from 'react';
import { v7 as uuidV7 } from 'uuid';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { refreshWorkshopProjection, WorkshopMutationError } from './client-http';

/**
 * `current`: the committed result's projections are loaded or loading.
 * `stale`: a refresh failed after the commit, with the read's `refreshError`.
 * `reloaded`: a manual reload succeeded after a stale refresh.
 */
type WorkshopCommandProjection =
  | Readonly<{ projection: 'current' | 'reloaded' }>
  | Readonly<{ projection: 'stale'; refreshError: unknown }>;

export type WorkshopCommandState<Action extends string> =
  | Readonly<{ status: 'idle' }>
  | Readonly<{ status: 'pending'; action: Action }>
  | Readonly<{ status: 'failed'; action: Action; error: unknown }>
  | (Readonly<{
    status: 'committed';
    action: Action;
    refreshing: boolean;
  }> & WorkshopCommandProjection);

export type WorkshopCommandSubmission =
  | Readonly<{ status: 'ignored' | 'committed' }>
  | Readonly<{ status: 'failed'; error: unknown }>;

/**
 * Owns one command from submission through projection refresh. A command is
 * sent once at a time, and a committed command is final: a later projection
 * GET failure only marks the view stale and never makes the command
 * submittable again.
 */
export function useWorkshopCommand<Action extends string>(options: Readonly<{
  disabled?: boolean;
  /**
   * Reloads the views the command changed and rejects when any of them did not reload. A bare
   * SWR `mutate(key)` resolves with the previous data when its fetch fails, so reload through
   * `useWorkshopDataReload` instead.
   */
  refreshProjections: () => Promise<unknown>;
}>) {
  const inFlight = useRef(false);
  const [state, setState] = useState<WorkshopCommandState<Action>>({ status: 'idle' });

  function refresh(refreshed: 'current' | 'reloaded'): Effect.Effect<WorkshopCommandProjection, unknown> {
    return portStep(() => refreshWorkshopProjection(options.refreshProjections)).pipe(
      Effect.map((outcome) => (outcome.ok
        ? { projection: refreshed }
        : { projection: 'stale', refreshError: outcome.error })),
    );
  }

  function submit(
    action: Action,
    send: () => Promise<unknown>,
  ): Promise<WorkshopCommandSubmission> {
    return runPromise(Effect.gen(function* () {
      if (options.disabled || inFlight.current || state.status === 'committed') {
        const ignored: WorkshopCommandSubmission = { status: 'ignored' };
        return ignored;
      }
      inFlight.current = true;
      setState({ status: 'pending', action });
      const sent = yield* Effect.result(portStep(send));
      if (Result.isFailure(sent)) {
        const error = sent.failure;
        inFlight.current = false;
        setState({ status: 'failed', action, error });
        const failed: WorkshopCommandSubmission = { status: 'failed', error };
        return failed;
      }
      setState({ status: 'committed', action, projection: 'current', refreshing: true });
      const refreshed = yield* refresh('current');
      inFlight.current = false;
      setState({ status: 'committed', action, refreshing: false, ...refreshed });
      const committed: WorkshopCommandSubmission = { status: 'committed' };
      return committed;
    }));
  }

  function reloadCommitted(): Promise<void> {
    return runPromise(Effect.gen(function* () {
      if (state.status !== 'committed' || state.refreshing) return;
      const committed = state;
      setState({ ...committed, refreshing: true });
      const { action } = committed;
      setState({ status: 'committed', action, refreshing: false, ...(yield* refresh('reloaded')) });
    }));
  }

  function dismissFailure(): void {
    setState((current) => (current.status === 'failed' ? { status: 'idle' } : current));
  }

  return { state, submit, reloadCommitted, dismissFailure };
}

/**
 * The client request ID an idempotent command sends. An unknown outcome may
 * have committed the command, so `settle` keeps the ID and resubmitting
 * replays the same request; a definitive failure replaces it, so the next
 * submission is a new request.
 */
export function useWorkshopClientRequestId() {
  const [clientRequestId, setClientRequestId] = useState(() => uuidV7());

  function settle(submission: WorkshopCommandSubmission): void {
    if (
      submission.status === 'failed'
      && !(submission.error instanceof WorkshopMutationError && submission.error.outcomeUnknown)
    ) {
      setClientRequestId(uuidV7());
    }
  }

  return { clientRequestId, settle };
}
