'use client';
import { useRef, useState } from 'react';
import { v7 as uuidV7 } from 'uuid';
import * as Effect from 'effect/Effect';
import * as Outcome from 'effect/Result';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  refreshWorkshopProjection,
  WORKSHOP_MUTATION_OUTCOME_MISMATCH,
  WorkshopMutationError,
  type WorkshopProjectionRefresh,
} from '@daoyuan/workshop-client/shell/client-http';

import { administrationConflictPresentation } from './administration-conflict-presentation';

export type AdministrationMutationOutcome<Result> =
  | Readonly<{ status: 'ignored' }>
  /** `reloaded` settles once the read model refresh finishes. */
  | Readonly<{ status: 'committed'; value: Result; reloaded: Promise<WorkshopProjectionRefresh> }>
  /** The server state moved; the read model is reloading for reconfirmation. */
  | Readonly<{ status: 'reconciling'; error: unknown }>
  | Readonly<{ status: 'failed'; error: unknown }>;

function reconciliationError(error: unknown): boolean {
  if (
    error instanceof WorkshopMutationError
    && error.code === WORKSHOP_MUTATION_OUTCOME_MISMATCH
  ) {
    return true;
  }
  return administrationConflictPresentation(error) !== null;
}

/**
 * Owns one administration command's idempotency and reconciliation. A
 * mutation ID belongs to the exact visible state and reason it was issued for
 * and is reused only while that request's outcome is unknown. Commits and
 * state conflicts reload the read model; the command stays pending until then.
 */
export function useAdministrationMutation(
  onReadModelChanged?: () => void | Promise<unknown>,
) {
  const identity = useRef<Readonly<{ fingerprint: string; mutationId: string }> | null>(null);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);

  function release(): void {
    inFlight.current = false;
    setPending(false);
  }

  function reload(): Promise<WorkshopProjectionRefresh> {
    return runPromise(portStep(() => refreshWorkshopProjection(onReadModelChanged)).pipe(
      Effect.ensuring(Effect.sync(release)),
    ));
  }

  function run<Result>(
    intent: unknown,
    send: (mutationId: string) => Promise<Result>,
  ): Promise<AdministrationMutationOutcome<Result>> {
    return runPromise(Effect.gen(function* () {
      if (inFlight.current) return { status: 'ignored' as const };
      const fingerprint = JSON.stringify(intent);
      if (identity.current?.fingerprint !== fingerprint) {
        identity.current = { fingerprint, mutationId: uuidV7() };
      }
      const { mutationId } = identity.current;
      inFlight.current = true;
      setPending(true);
      const sent = yield* Effect.result(portStep(() => send(mutationId)));
      if (Outcome.isSuccess(sent)) {
        identity.current = null;
        return { status: 'committed' as const, value: sent.success, reloaded: reload() };
      }
      const error = sent.failure;
      if (!(error instanceof WorkshopMutationError && error.outcomeUnknown)) {
        identity.current = null;
      }
      if (!reconciliationError(error)) {
        release();
        return { status: 'failed' as const, error };
      }
      void reload();
      return { status: 'reconciling' as const, error };
    }));
  }

  return { pending, run };
}
