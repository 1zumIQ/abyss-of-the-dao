'use client';

import { Button } from '@daoyuan/ui/button';
import { Input } from '@daoyuan/ui/input';
import { useId, useState } from 'react';

import {
  WorkshopModal,
  WorkshopModalClose,
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayFooter,
  WorkshopOverlayHeader,
} from '@/modules/shell/ui/WorkshopOverlay';

export interface PromptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  label: string;
  placeholder?: string;
  maxLength?: number;
  initialValue?: string;
  /** Returns an error message to show in place, or null when the value is valid. */
  validate?: (value: string) => string | null;
  onConfirm: (value: string) => void;
}

/**
 * Controlled prompt dialog with one validated text input.
 * Validation errors stay next to the field; the caller owns `open`.
 */
export function PromptDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  destructive = false,
  busy = false,
  label,
  placeholder,
  maxLength,
  initialValue = '',
  validate,
  onConfirm,
}: PromptDialogProps) {
  const inputId = useId();
  const errorId = useId();
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(open);

  // 打开时重置输入与校验错误(渲染期间调整状态,避免 effect 级联渲染)。
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setValue(initialValue);
      setError(null);
    }
  }

  const confirm = () => {
    const message = validate?.(value) ?? null;
    setError(message);
    if (message) return;
    onConfirm(value);
  };

  return (
    <WorkshopModal open={open} onOpenChange={onOpenChange}>
      <WorkshopModalContent>
        <WorkshopOverlayHeader>
          <WorkshopModalTitle>{title}</WorkshopModalTitle>
          <WorkshopModalDescription>{description}</WorkshopModalDescription>
        </WorkshopOverlayHeader>
        <WorkshopOverlayBody>
          <div className="c-ed-dialog__field">
            <label className="c-ed-dialog__label" htmlFor={inputId}>
              {label}
            </label>
            <Input
              id={inputId}
              value={value}
              placeholder={placeholder}
              maxLength={maxLength}
              disabled={busy}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={(event) => {
                setValue(event.target.value);
                if (error) setError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  confirm();
                }
              }}
            />
            {error ? (
              <p className="c-ed-dialog__error" id={errorId} role="alert">
                {error}
              </p>
            ) : null}
          </div>
        </WorkshopOverlayBody>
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
            onClick={confirm}
          >
            {confirmLabel}
          </Button>
        </WorkshopOverlayFooter>
      </WorkshopModalContent>
    </WorkshopModal>
  );
}
