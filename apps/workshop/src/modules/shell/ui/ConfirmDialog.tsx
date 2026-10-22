'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/ui/messages';


import { Button } from '@daoyuan/ui/button';
import type { ComponentProps } from 'react';

import {
  WorkshopModal,
  WorkshopModalClose,
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayFooter,
  WorkshopOverlayHeader,
} from './WorkshopOverlay';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  /** Failure of the confirmed action, shown inside the dialog so it can be read before retrying or cancelling. */
  error?: string | null;
  onConfirm: () => void;
  onCloseAutoFocus?: ComponentProps<
    typeof WorkshopModalContent
  >['onCloseAutoFocus'];
}

/**
 * Controlled confirmation dialog for Workshop actions.
 * The caller owns `open`; `onConfirm` does not close the dialog by itself.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = false,
  busy = false,
  error = null,
  onConfirm,
  onCloseAutoFocus,
}: ConfirmDialogProps) {
  const translateCopy = useTranslations(messages);
  confirmLabel ??= translateCopy("confirmdialog.confirm");
  cancelLabel ??= translateCopy("confirmdialog.cancel");
  return (
    <WorkshopModal open={open} onOpenChange={onOpenChange}>
      <WorkshopModalContent onCloseAutoFocus={onCloseAutoFocus}>
        <WorkshopOverlayHeader>
          <WorkshopModalTitle>{title}</WorkshopModalTitle>
          <WorkshopModalDescription>{description}</WorkshopModalDescription>
        </WorkshopOverlayHeader>
        {error ? (
          <WorkshopOverlayBody>
            <p className="m-0 text-sm text-destructive break-words [overflow-wrap:anywhere]" role="alert">{error}</p>
          </WorkshopOverlayBody>
        ) : null}
        <WorkshopOverlayFooter>
          <WorkshopModalClose asChild>
            <Button type="button" variant="outline" disabled={busy}>
              {cancelLabel}
            </Button>
          </WorkshopModalClose>
          <Button
            type="button"
            variant={destructive ? 'destructive' : 'default'}
            disabled={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </WorkshopOverlayFooter>
      </WorkshopModalContent>
    </WorkshopModal>
  );
}
