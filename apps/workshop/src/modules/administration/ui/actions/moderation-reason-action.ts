'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/messages';


import { useState } from 'react';
import { z } from 'zod';

import { presentWorkshopMutationFailure, WorkshopMutationError, workshopMutationFailureDetails } from '@daoyuan/workshop-client/shell/client-http';
import type { WorkshopMutationFailureDetails } from '@daoyuan/workshop-client/shell/client-http';

import { useAdministrationMutation } from './administration-mutation';
import { canonicalizeAdministrationReason } from './commands';
import type { ModerationActionNoticeState } from './moderation-action-notice';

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
  request,
}: Readonly<{
  copy: Readonly<{
    committed: string;
    /** Shown for an invalid reason and for a failure without specific copy. */
    failed: string;
    reloadFailed: string;
  }>;
  disabled: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  request: (reason: string) => Readonly<{
    intent: unknown;
    send: (mutationId: string) => Promise<unknown>;
  }>;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const mutation = useAdministrationMutation(onReadModelChanged);
  const { pending } = mutation;
  const [open, setOpen] = useState(false);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);
  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && open) setOpen(false);
  }
  const [error, setError] = useState<string | null>(null);
  // Only a rejected reason marks the field invalid; action failures keep their own facts.
  const [reasonInvalid, setReasonInvalid] = useState(false);
  const [errorDetails, setErrorDetails] = useState<WorkshopMutationFailureDetails | null>(null);
  function showError(text: string | null, details: WorkshopMutationFailureDetails | null = null, invalid = false) {
    setError(text);
    setErrorDetails(details);
    setReasonInvalid(invalid);
  }
  const [notice, setNotice] = useState<ModerationActionNoticeState | null>(null);

  function changeOpen(next: boolean) {
    if (disabled || pending) return;
    setOpen(next);
    showError(null);
    if (next) setNotice(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    const rawReason = new FormData(event.currentTarget).get('reason');
    if (typeof rawReason !== 'string') {
      showError(translateCopy("packagemoderationaction.enterAReasonForThisAction"), null, true);
      return;
    }

    let reason: string;
    try {
      reason = canonicalizeAdministrationReason(rawReason);
    } catch {
      showError(copy.failed, null, true);
      return;
    }

    showError(null);
    setNotice(null);
    const { intent, send } = request(reason);
    const outcome = await mutation.run(intent, send);
    switch (outcome.status) {
      case 'committed':
        setOpen(false);
        setNotice(await outcome.reloaded
          ? { message: copy.committed, tone: 'success' }
          : { message: copy.reloadFailed, tone: 'error' });
        return;
      case 'reconciling':
        setOpen(false);
        showError(null);
        setNotice({ message: outcome.message, tone: 'error',
          details: workshopMutationFailureDetails(outcome.error, 'administration_moderation') });
        return;
      case 'failed':
        showError(
          presentWorkshopMutationFailure(outcome.error, copy.failed, locale),
          workshopMutationFailureDetails(outcome.error, 'administration_moderation'),
          // The reason is this command's only input: a local command validation
          // failure or a content rejection concerns it.
          outcome.error instanceof z.ZodError || (outcome.error instanceof WorkshopMutationError && !outcome.error.outcomeUnknown
            && (outcome.error.status === 413 || outcome.error.status === 415 || outcome.error.status === 422)),
        );
        return;
    }
  }

  return {
    changeOpen,
    error,
    errorDetails,
    notice,
    open: !disabled && open,
    pending,
    reasonInvalid,
    submit,
  };
}
