'use client';

import { Button } from '@daoyuan/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@daoyuan/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@daoyuan/ui/field';
import { Textarea } from '@daoyuan/ui/textarea';

export function ModerationReasonDialog({
  confirmLabel,
  confirmVariant,
  description,
  error,
  onOpenChange,
  onSubmit,
  open,
  pending,
  pendingLabel,
  reasonDescription,
  reasonId,
  reasonLabel,
  targetLabel,
  title,
}: Readonly<{
  confirmLabel: string;
  confirmVariant: 'default' | 'destructive';
  description: string;
  error: string | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  open: boolean;
  pending: boolean;
  pendingLabel: string;
  reasonDescription: string;
  reasonId: string;
  reasonLabel: string;
  targetLabel: string;
  title: string;
}>) {
  const dialogDescriptionId = `${reasonId}-dialog-description`;
  const reasonDescriptionId = `${reasonId}-description`;
  const reasonErrorId = `${reasonId}-error`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={dialogDescriptionId}>
        <DialogTitle>{title}</DialogTitle>
        <p className="c-admin-dialog__description" id={dialogDescriptionId}>
          {description}
        </p>
        <form
          aria-busy={pending || undefined}
          className="c-admin-dialog__form"
          onSubmit={onSubmit}
        >
          <Field>
            <FieldLabel htmlFor={reasonId}>{reasonLabel}</FieldLabel>
            <Textarea
              aria-describedby={error
                ? `${reasonDescriptionId} ${reasonErrorId}`
                : reasonDescriptionId}
              aria-invalid={error ? true : undefined}
              disabled={pending}
              id={reasonId}
              maxLength={1000}
              name="reason"
              required
              rows={3}
            />
            <FieldDescription id={reasonDescriptionId}>
              {reasonDescription}
            </FieldDescription>
            {error ? (
              <p
                aria-live="polite"
                className="c-admin-form__message c-admin-form__message--error"
                id={reasonErrorId}
              >
                {error}
              </p>
            ) : null}
          </Field>
          <div className="c-admin-dialog__actions">
            <DialogClose asChild>
              <Button disabled={pending} type="button" variant="outline">
                取消
              </Button>
            </DialogClose>
            <Button
              aria-label={`${confirmLabel} ${targetLabel}`}
              disabled={pending}
              type="submit"
              variant={confirmVariant}
            >
              {pending ? pendingLabel : confirmLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
