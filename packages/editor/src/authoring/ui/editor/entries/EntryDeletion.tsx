'use client';

import { useCallback, type RefObject } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { deleteEntry } from '../../api/entries';
import { useDraftCoordinator, type useDraftSection } from '../../state';
import { messages } from './messages';

/** Deletes one entry after flushing the ordering, which a deletion would otherwise invalidate. */
export function useEntryDeletion({ draftId, entryId, controller, onDeleted, onPendingChange }: Readonly<{
  draftId: string;
  entryId: string;
  controller: Pick<ReturnType<typeof useDraftSection>, 'structural'>;
  onDeleted?: (entryId: string) => void;
  onPendingChange?: (pending: boolean) => void;
}>) {
  const coordinator = useDraftCoordinator();
  return useCallback(() => runPromise(Effect.gen(function* () {
    onPendingChange?.(true);
    yield* Effect.gen(function* () {
      yield* awaitPort(coordinator.flush('entries'));
      yield* awaitPort(controller.structural(
        'delete_draft_entry',
        (expectedRevision) => deleteEntry({ draftId, entryId, expectedRevision }),
        ['entries'],
      ));
      onDeleted?.(entryId);
    }).pipe(
      Effect.ensuring(Effect.sync(() => {
        onPendingChange?.(false);
      })),
    );
  })), [controller, coordinator, draftId, entryId, onDeleted, onPendingChange]);
}

export function EntryDeleteDialog({ open, onOpenChange, busy, returnFocusRef, onConfirm }: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
  onConfirm: () => void;
}>) {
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
