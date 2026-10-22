'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/messages';


import { useState } from 'react';

import { presentWorkshopMutationFailure } from '@/modules/shell/ui/client-http';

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
  const mutation = useAdministrationMutation(onReadModelChanged);
  const { pending } = mutation;
  const [open, setOpen] = useState(false);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);
  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && open) setOpen(false);
  }
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<ModerationActionNoticeState | null>(null);

  function changeOpen(next: boolean) {
    if (disabled || pending) return;
    setOpen(next);
    setError(null);
    if (next) setNotice(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    const rawReason = new FormData(event.currentTarget).get('reason');
    if (typeof rawReason !== 'string') {
      setError(translateCopy("packagemoderationaction.enterAReasonForThisAction"));
      return;
    }

    let reason: string;
    try {
      reason = canonicalizeAdministrationReason(rawReason);
    } catch {
      setError(copy.failed);
      return;
    }

    setError(null);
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
        setError(null);
        setNotice({ message: outcome.message, tone: 'error' });
        return;
      case 'failed':
        setError(presentWorkshopMutationFailure(outcome.error, copy.failed));
        return;
    }
  }

  return {
    changeOpen,
    error,
    notice,
    open: !disabled && open,
    pending,
    submit,
  };
}
