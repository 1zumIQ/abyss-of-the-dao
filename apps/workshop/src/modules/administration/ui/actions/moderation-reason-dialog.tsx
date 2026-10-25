'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/messages';


import { Button } from '@daoyuan/ui/button';
import { Field, FieldDescription, FieldLabel } from '@daoyuan/ui/field';
import { Textarea } from '@daoyuan/ui/textarea';

import {
  WorkshopModal,
  WorkshopModalClose,
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayFooter,
  WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import type { WorkshopMutationFailureDetails } from '@daoyuan/workshop-client/shell/client-http';

export function ModerationReasonDialog({
  confirmLabel,
  confirmVariant,
  description,
  error,
  errorDetails = null,
  onOpenChange,
  onSubmit,
  open,
  pending,
  pendingLabel,
  reasonDescription,
  reasonId,
  reasonInvalid = error !== null,
  reasonLabel,
  targetLabel,
  title,
}: Readonly<{
  confirmLabel: string;
  confirmVariant: 'default' | 'destructive';
  description: string;
  error: string | null;
  /** Copyable facts of a failed action; absent for a rejected reason. */
  errorDetails?: WorkshopMutationFailureDetails | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  open: boolean;
  pending: boolean;
  pendingLabel: string;
  reasonDescription: string;
  reasonId: string;
  /** Whether `error` rejects the reason itself rather than the action. */
  reasonInvalid?: boolean;
  reasonLabel: string;
  targetLabel: string;
  title: string;
}>) {
  const translateCopy = useTranslations(messages);
  const reasonDescriptionId = `${reasonId}-description`;
  const reasonErrorId = `${reasonId}-error`;

  return (
    <WorkshopModal open={open} onOpenChange={onOpenChange}>
      <WorkshopModalContent>
        <WorkshopOverlayHeader>
          <WorkshopModalTitle className="wrap-anywhere">{title}</WorkshopModalTitle>
          <WorkshopModalDescription>{description}</WorkshopModalDescription>
        </WorkshopOverlayHeader>
        <form
          aria-busy={pending || undefined}
          className="c-admin-dialog__form"
          onSubmit={onSubmit}
        >
          <WorkshopOverlayBody>
            <Field>
              <FieldLabel htmlFor={reasonId}>{reasonLabel}</FieldLabel>
              <Textarea
                aria-describedby={error && reasonInvalid
                  ? `${reasonDescriptionId} ${reasonErrorId}`
                  : reasonDescriptionId}
                aria-invalid={error && reasonInvalid ? true : undefined}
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
                  className="c-feedback-text"
                  data-tone="error"
                  id={reasonErrorId}
                >
                  {error}
                </p>
              ) : null}
              {error && errorDetails ? <FailureDetails {...errorDetails} /> : null}
            </Field>
          </WorkshopOverlayBody>
          <WorkshopOverlayFooter>
            <WorkshopModalClose asChild>
              <Button disabled={pending} type="button" variant="outline">
                {translateCopy("moderationreasondialog.cancel")}</Button>
            </WorkshopModalClose>
            <Button
              aria-label={`${confirmLabel} ${targetLabel}`}
              disabled={pending}
              type="submit"
              variant={confirmVariant}
            >
              {pending ? pendingLabel : confirmLabel}
            </Button>
          </WorkshopOverlayFooter>
        </form>
      </WorkshopModalContent>
    </WorkshopModal>
  );
}
