'use client';
import type { Locale } from '@daoyuan/i18n/core';
import { useLocale } from '@daoyuan/i18n/react';
import { useRef, useState } from 'react';
import { v7 as uuidV7 } from 'uuid';

import { refreshWorkshopProjection, WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';

import { administrationConflictPresentation } from './administration-conflict-presentation';
import { WORKSHOP_MUTATION_OUTCOME_MISMATCH } from './moderation-mutation-outcome';

export type AdministrationMutationOutcome<Result> =
  | Readonly<{ status: 'ignored' }>
  /** `reloaded` settles once the read model refresh finishes. */
  | Readonly<{ status: 'committed'; value: Result; reloaded: Promise<boolean> }>
  /** The server state moved; the read model is reloading for reconfirmation. */
  | Readonly<{ status: 'reconciling'; message: string; error: unknown }>
  | Readonly<{ status: 'failed'; error: unknown }>;

function reconciliationMessage(error: unknown, locale: Locale): string | null {
  if (
    error instanceof WorkshopMutationError
    && error.code === WORKSHOP_MUTATION_OUTCOME_MISMATCH
  ) {
    return error.message;
  }
  return administrationConflictPresentation(error, locale)?.message ?? null;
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
  const { locale } = useLocale();
  const identity = useRef<Readonly<{ fingerprint: string; mutationId: string }> | null>(null);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);

  function release(): void {
    inFlight.current = false;
    setPending(false);
  }

  function reload(): Promise<boolean> {
    return refreshWorkshopProjection(onReadModelChanged).finally(release);
  }

  async function run<Result>(
    intent: unknown,
    send: (mutationId: string) => Promise<Result>,
  ): Promise<AdministrationMutationOutcome<Result>> {
    if (inFlight.current) return { status: 'ignored' };
    const fingerprint = JSON.stringify(intent);
    if (identity.current?.fingerprint !== fingerprint) {
      identity.current = { fingerprint, mutationId: uuidV7() };
    }
    inFlight.current = true;
    setPending(true);
    try {
      const value = await send(identity.current.mutationId);
      identity.current = null;
      return { status: 'committed', value, reloaded: reload() };
    } catch (error) {
      if (!(error instanceof WorkshopMutationError && error.outcomeUnknown)) {
        identity.current = null;
      }
      const message = reconciliationMessage(error, locale);
      if (message === null) {
        release();
        return { status: 'failed', error };
      }
      void reload();
      return { status: 'reconciling', message, error };
    }
  }

  return { pending, run };
}
