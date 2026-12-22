'use client';
import { selectMessage, type LocalizedText } from '@daoyuan/i18n/core';
import { useLocale } from '@daoyuan/i18n/react';
import { messages } from '../shared-messages';


import { useState } from 'react';
import { z } from 'zod';

import type { WorkshopRequestReport } from '@daoyuan/workshop-client/data';
import { WorkshopMutationError, workshopMutationFailureDetails } from '@daoyuan/workshop-client/shell/client-http';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { useAdministrationMutation } from './administration-mutation';
import { canonicalizeAdministrationReason } from './commands';
import { resolveAdministrationMessage, type AdministrationNoticeState } from './administration-notice';

/**
 * Owns a reason-confirmed moderation action's dialog and outcome: pausing
 * closes the dialog, the reason is canonicalized before the command runs, and
 * each outcome maps to the dialog error or the action notice. Actions keep
 * only their command, expected outcome and copy.
 */
export function useModerationReasonAction({
  copy,
  disabled,
  onReadModelChanged,
  report,
  request,
}: Readonly<{
  copy: Readonly<{
    committed: LocalizedText;
    /** Shown for an invalid reason and for a failure without specific copy. */
    failed: LocalizedText;
    reloadFailed: LocalizedText;
  }>;
  disabled: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  /** The request `send` makes, which names a failure raised around it. */
  report: WorkshopRequestReport;
  request: (reason: string) => Readonly<{
    intent: unknown;
    send: (mutationId: string) => Promise<unknown>;
  }>;
}>) {
  const { locale } = useLocale();
  const mutation = useAdministrationMutation(onReadModelChanged);
  const { pending } = mutation;
  const [open, setOpen] = useState(false);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);
  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && open) setOpen(false);
  }
  // Only a rejected reason marks the field invalid; action failures keep their own facts.
  const [error, setError] = useState<Readonly<{
    text: LocalizedText;
    failure?: unknown;
    reasonInvalid?: boolean;
  }> | null>(null);
  const [notice, setNotice] = useState<AdministrationNoticeState | null>(null);

  function changeOpen(next: boolean) {
    if (disabled || pending) return;
    setOpen(next);
    setError(null);
    if (next) setNotice(null);
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    return runPromise(Effect.gen(function* () {
      event.preventDefault();
      if (disabled) return;
      const rawReason = new FormData(event.currentTarget).get('reason');
      if (typeof rawReason !== 'string') {
        setError({ text: selectMessage(messages, 'packagemoderationaction.enterAReasonForThisAction'), reasonInvalid: true });
        return;
      }

      let reason: string;
      try {
        reason = canonicalizeAdministrationReason(rawReason);
      } catch {
        setError({ text: copy.failed, reasonInvalid: true });
        return;
      }

      setError(null);
      setNotice(null);
      const { intent, send } = request(reason);
      const outcome = yield* awaitPort(mutation.run(intent, send));
      switch (outcome.status) {
        case 'committed':
          setOpen(false);
          setNotice((yield* awaitPort(outcome.reloaded))
            ? { text: copy.committed, tone: 'success' }
            : { text: copy.reloadFailed, tone: 'error' });
          return;
        case 'reconciling':
          setOpen(false);
          setError(null);
          setNotice({ text: copy.failed, error: outcome.error, tone: 'error',
            details: workshopMutationFailureDetails(outcome.error, report) });
          return;
        case 'failed':
          setError({
            text: copy.failed,
            failure: outcome.error,
            // The reason is this command's only input: a local command validation
            // failure or a content rejection concerns it.
            reasonInvalid: outcome.error instanceof z.ZodError || (outcome.error instanceof WorkshopMutationError && !outcome.error.outcomeUnknown
              && (outcome.error.status === 413 || outcome.error.status === 415 || outcome.error.status === 422)),
          });
          return;
      }
    }));
  }

  return {
    changeOpen,
    error: error ? resolveAdministrationMessage(error.text, locale, error.failure) : null,
    errorDetails: error ? workshopMutationFailureDetails(error.failure, report) : null,
    notice,
    open: !disabled && open,
    pending,
    reasonInvalid: error?.reasonInvalid ?? false,
    submit,
  };
}
