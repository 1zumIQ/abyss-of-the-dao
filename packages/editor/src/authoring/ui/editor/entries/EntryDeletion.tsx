'use client';

import { useRef, useState } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { deleteEntry } from '../../api/entries';
import { useDraftCoordinator, type useDraftSection } from '../../state';
import { settleDraftCommand } from '../../state/unanswered-failures';
import { messages } from './messages';

/**
 * Deletes one entry after a confirmation, once the ordering it would otherwise
 * invalidate is saved. The dialog closes only when the entry is gone and then
 * gives focus back to the entry menu.
 */
export function useEntryDeletion({ draftId, entryId, controller, onDeleted, onPendingChange }: Readonly<{
  draftId: string;
  entryId: string;
  controller: Pick<ReturnType<typeof useDraftSection>, 'structural'>;
  onDeleted?: (entryId: string) => void;
  onPendingChange?: (pending: boolean) => void;
}>) {
  const coordinator = useDraftCoordinator();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);

  function confirm() {
    if (deleting) return;
    setDeleting(true);
    onPendingChange?.(true);
    settleDraftCommand(
      Effect.gen(function* () {
        yield* awaitPort(coordinator.flush('entries'));
        yield* awaitPort(controller.structural(
          'delete_draft_entry',
          (expectedRevision) => deleteEntry({ draftId, entryId, expectedRevision }),
          ['entries'],
        ));
        onDeleted?.(entryId);
        setOpen(false);
      }).pipe(Effect.ensuring(Effect.sync(() => {
        onPendingChange?.(false);
        setDeleting(false);
      }))),
      'delete_draft_entry',
    );
  }

  return {
    deleting,
    menuRef,
    requestDelete: () => setOpen(true),
    dialog: { open, onOpenChange: setOpen, busy: deleting, returnFocusRef: menuRef, onConfirm: confirm },
  };
}

export function EntryDeleteDialog({ open, onOpenChange, busy, returnFocusRef, onConfirm }: ReturnType<typeof useEntryDeletion>['dialog']) {
  const translateCopy = useTranslations(messages);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        if (returnFocusRef.current?.isConnected) {
          returnFocusRef.current.focus({ preventScroll: true });
        }
      }}
      title={translateCopy("deleteEntry2")}
      description={translateCopy("entryeditor.theEntryWillBeRemovedFromTheCurrentDraft")}
      confirmLabel={translateCopy("entryeditor.deleteEntry")}
      destructive
      busy={busy}
      onConfirm={onConfirm}
    />
  );
}
