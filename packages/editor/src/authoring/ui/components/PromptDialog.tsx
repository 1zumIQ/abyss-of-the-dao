'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '../messages';


import { Button } from '@daoyuan/ui/button';
import { InputFeedback } from '@daoyuan/ui/feedback';
import { InputGroupInput } from '@daoyuan/ui/input-group';
import { useId, useRef, useState, type ReactNode } from 'react';

import {
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayFooter,
  WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';
import { Dialog, DialogClose } from '@daoyuan/ui/dialog';

export interface PromptDialogProps {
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
  /** The failure's copyable report, shown under `error`. */
  errorDetails?: ReactNode;
  label: string;
  placeholder?: string;
  maxLength?: number;
  initialValue?: string;
  /** Returns an error message to show in place, or null when the value is valid. */
  validate?: (value: string) => string | null;
  onConfirm: (value: string) => void;
}

type PromptDialogContentProps = Omit<PromptDialogProps, 'open' | 'onOpenChange'>;

function PromptDialogContent({
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = false,
  busy = false,
  error: actionError = null,
  errorDetails = null,
  label,
  placeholder,
  maxLength,
  initialValue = '',
  validate,
  onConfirm,
}: PromptDialogContentProps) {
  const translateCopy = useTranslations(messages);
  confirmLabel ??= translateCopy("promptdialogcontent.confirm");
  cancelLabel ??= translateCopy("promptdialogcontent.cancel");
  const inputId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const confirm = () => {
    const value = inputRef.current?.value ?? '';
    const message = validate?.(value) ?? null;
    setError(message);
    if (message) return;
    onConfirm(value);
  };

  return (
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
          <InputFeedback label={label} message={error} descriptionId={errorId}>
            <InputGroupInput
              ref={inputRef}
              id={inputId}
              defaultValue={initialValue}
              placeholder={placeholder}
              {...codePointLimit(maxLength)}
              disabled={busy}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={() => {
                if (error) setError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  confirm();
                }
              }}
            />
          </InputFeedback>
        </div>
        {actionError ? (
          <p className="m-0 text-sm text-destructive break-words [overflow-wrap:anywhere]" role="alert">{actionError}</p>
        ) : null}
        {actionError ? errorDetails : null}
      </WorkshopOverlayBody>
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
          onClick={confirm}
        >
          {confirmLabel}
        </Button>
      </WorkshopOverlayFooter>
    </WorkshopModalContent>
  );
}

/**
 * Prompt dialog with one validated native text input.
 * The caller owns `open`; each opening mounts a fresh editing session.
 */
export function PromptDialog({
  open,
  onOpenChange,
  ...contentProps
}: PromptDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? <PromptDialogContent {...contentProps} /> : null}
    </Dialog>
  );
}
