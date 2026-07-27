'use client';

import { Button } from '@daoyuan/ui/button';
import {
  WorkshopModal,
  WorkshopModalClose,
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayFooter,
  WorkshopOverlayHeader,
} from '@/modules/shell/ui';
import type { ComponentProps } from 'react';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCloseAutoFocus?: ComponentProps<
    typeof WorkshopModalContent
  >['onCloseAutoFocus'];
}

/**
 * Controlled confirmation dialog shared by the draft editor workspaces.
 * The caller owns `open`; `onConfirm` does not close the dialog by itself.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  destructive = false,
  busy = false,
  onConfirm,
  onCloseAutoFocus,
}: ConfirmDialogProps) {
  return (
    <WorkshopModal open={open} onOpenChange={onOpenChange}>
      <WorkshopModalContent onCloseAutoFocus={onCloseAutoFocus}>
        <WorkshopOverlayHeader>
          <WorkshopModalTitle>{title}</WorkshopModalTitle>
          <WorkshopModalDescription>{description}</WorkshopModalDescription>
        </WorkshopOverlayHeader>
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
