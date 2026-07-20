'use client';

import { Button } from '@daoyuan/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@daoyuan/ui/dialog';

export interface ConfigConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  message?: string | null;
  onConfirm: () => void;
}

/**
 * 配置区自用的轻量确认对话框(避免跨模块引用 authoring)。
 * `open` 由调用方持有;`onConfirm` 不会自动关闭对话框。
 */
export function ConfigConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = '取消',
  busy = false,
  message = null,
  onConfirm,
}: ConfigConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <p className="c-config-dialog__description">{description}</p>
        {message ? (
          <p className="c-config-dialog__message" role="alert">{message}</p>
        ) : null}
        <div className="c-config-dialog__actions">
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={busy}>
              {cancelLabel}
            </Button>
          </DialogClose>
          <Button
            type="button"
            variant="destructive"
            disabled={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
