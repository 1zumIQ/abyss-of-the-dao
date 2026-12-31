'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Button } from '@daoyuan/ui/button';
import type { ComponentProps, ReactNode } from 'react';

import {
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayFooter,
  WorkshopOverlayHeader,
} from './WorkshopOverlay';
import { Dialog, DialogClose } from '@daoyuan/ui/dialog';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  /** What the user must be able to check before confirming, such as the affected names; it scrolls when long. */
  children?: ReactNode;
  /** Failure of the confirmed action, shown inside the dialog so it can be read before retrying or cancelling. */
  error?: string | null;
  /** The failure's copyable report, shown under `error`. */
  errorDetails?: ReactNode;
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
  children = null,
  error = null,
  errorDetails = null,
  onConfirm,
  onCloseAutoFocus,
}: ConfirmDialogProps) {
  const translateCopy = useTranslations(messages);
  confirmLabel ??= translateCopy("confirmdialog.confirm");
  cancelLabel ??= translateCopy("confirmdialog.cancel");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <WorkshopModalContent onCloseAutoFocus={onCloseAutoFocus}>
        <WorkshopOverlayHeader>
          <WorkshopModalTitle>{title}</WorkshopModalTitle>
          <WorkshopModalDescription>{description}</WorkshopModalDescription>
        </WorkshopOverlayHeader>
        {children || error ? (
          <WorkshopOverlayBody>
            {children}
            {error ? <p className="m-0 text-sm text-destructive break-words [overflow-wrap:anywhere]" role="alert">{error}</p> : null}
            {error ? errorDetails : null}
          </WorkshopOverlayBody>
        ) : null}
        <WorkshopOverlayFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={busy}>
              {cancelLabel}
            </Button>
          </DialogClose>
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
    </Dialog>
  );
}
