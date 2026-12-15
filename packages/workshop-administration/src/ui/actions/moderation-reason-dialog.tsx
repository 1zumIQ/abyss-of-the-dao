'use client';
import { WORKSHOP_MODERATION_REASON_MAX_LENGTH } from '@daoyuan/workshop-governance/moderation/domain';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { codePointLength } from '@daoyuan/schema/text';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '../shared-messages';

import { Button } from '@daoyuan/ui/button';
import { Textarea } from '@daoyuan/ui/textarea';
import { useRef, useState, type ReactNode } from 'react';

import {
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayFooter,
  WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';
import { Dialog, DialogClose } from '@daoyuan/ui/dialog';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import type { WorkshopMutationFailureDetails } from '@daoyuan/workshop-client/shell/client-http';

import { AdministrationIdChip } from '../administration-detail';
import { AdministrationCoverMark, type AdministrationCover } from '../administration-list';
import './moderation-reason-dialog.css';

/**
 * What the action acts on, as the dialog's target card shows it: the identity a list shows, one
 * line of context, and the raw ID to check against.
 */
type ModerationReasonTarget = Readonly<{
  /** Names the target, e.g. "青云宗扩展". */
  title: string;
  /** One line of context, e.g. "by 清风 · Mod · v0.9.4 · 12 versions". */
  context: string;
  cover: AdministrationCover;
  /** The raw ID; a target of many things, such as a bulk selection, has none. */
  id?: Readonly<{ copyLabel: string; label: string; operation: string; value: string }>;
}>;

/** One consequence of the action; a danger one, such as locking oneself out, takes the error tone. */
export type ModerationReasonEffect = Readonly<{
  icon: ReactNode;
  text: string;
  tone?: 'danger';
}>;

/**
 * Where focus returns once the dialog closes: the element that opened it, or, for an item of a menu
 * that closes as the dialog opens, the button that opened the menu.
 */
function focusReturnTarget(active: Element | null): HTMLElement | null {
  if (!(active instanceof HTMLElement)) return null;
  const menu = active.closest('[role="menu"]');
  if (menu === null || menu.id === '') return active;
  const trigger = document.querySelector(`[aria-controls="${CSS.escape(menu.id)}"]`);
  return trigger instanceof HTMLElement ? trigger : active;
}

/**
 * The one reason dialog every moderation and account action opens: a title that names the target,
 * its target card, what the action does, and the reason. Confirming stays disabled until the reason
 * has text.
 */
export function ModerationReasonDialog({
  open,
  onOpenChange,
  title,
  ...form
}: Readonly<{
  onOpenChange: (open: boolean) => void;
  open: boolean;
  title: string;
}> & ModerationReasonFormProps) {
  // The dialog opens from a button or a menu, not a DialogTrigger, so it returns focus itself.
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <WorkshopModalContent
        className="c-admin-reason-dialog"
        overlayClassName="c-admin-reason-backdrop"
        onCloseAutoFocus={(event) => {
          const element = opener.current;
          opener.current = null;
          if (element?.isConnected) {
            event.preventDefault();
            element.focus();
          }
        }}
        onOpenAutoFocus={() => {
          opener.current = focusReturnTarget(document.activeElement);
        }}
        showCloseButton={false}
      >
        <WorkshopOverlayHeader>
          <WorkshopModalTitle className="wrap-anywhere">{title}</WorkshopModalTitle>
          <WorkshopModalDescription>{form.description}</WorkshopModalDescription>
        </WorkshopOverlayHeader>
        {/* The form mounts with the dialog, so every opening starts with an empty reason. */}
        <ModerationReasonForm {...form} />
      </WorkshopModalContent>
    </Dialog>
  );
}

type ModerationReasonFormProps = Readonly<{
  confirmLabel: string;
  confirmVariant: 'default' | 'destructive';
  description: string;
  effects: readonly ModerationReasonEffect[];
  error: string | null;
  /** Copyable facts of a failed action; absent for a rejected reason. */
  errorDetails?: WorkshopMutationFailureDetails | null;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  pending: boolean;
  pendingLabel: string;
  reasonDescription: string;
  reasonId: string;
  /** Whether `error` rejects the reason itself rather than the action. */
  reasonInvalid?: boolean;
  reasonLabel: string;
  reasonMaxLength?: number;
  reasonPlaceholder?: string;
  target: ModerationReasonTarget;
}>;

function ModerationReasonForm({
  confirmLabel,
  confirmVariant,
  effects,
  error,
  errorDetails = null,
  onSubmit,
  pending,
  pendingLabel,
  reasonDescription,
  reasonId,
  reasonInvalid = error !== null,
  reasonLabel,
  reasonMaxLength = WORKSHOP_MODERATION_REASON_MAX_LENGTH,
  reasonPlaceholder,
  target,
}: ModerationReasonFormProps) {
  const translateCopy = useTranslations(messages);
  const [reason, setReason] = useState('');
  const reasonDescriptionId = `${reasonId}-description`;
  const reasonErrorId = `${reasonId}-error`;

  return (
    <form
      aria-busy={pending || undefined}
      className="c-admin-dialog__form"
      onSubmit={onSubmit}
    >
      <WorkshopOverlayBody className="c-admin-reason">
        <div className="c-admin-reason__target">
          <div className="c-admin-ident">
            <AdministrationCoverMark cover={target.cover} title={target.title} />
            <div className="c-admin-ident__text">
              <span className="c-admin-ident__title">{target.title}</span>
              <span className="c-admin-ident__sub">{target.context}</span>
            </div>
          </div>
          {target.id ? (
            <div className="c-admin-reason__id">
              <AdministrationIdChip {...target.id} />
            </div>
          ) : null}
        </div>
        {effects.length === 0 ? null : (
          <ul aria-label={translateCopy('moderationreasondialog.effects')} className="c-admin-reason__effects">
            {effects.map((effect) => (
              <li key={effect.text} data-tone={effect.tone}>{effect.icon}{effect.text}</li>
            ))}
          </ul>
        )}
        <div className="c-admin-reason__field">
          <label htmlFor={reasonId}>{reasonLabel}</label>
          <Textarea
            aria-describedby={error && reasonInvalid
              ? `${reasonDescriptionId} ${reasonErrorId}`
              : reasonDescriptionId}
            aria-invalid={error && reasonInvalid ? true : undefined}
            disabled={pending}
            id={reasonId}
            {...codePointLimit(reasonMaxLength)}
            name="reason"
            onChange={(event) => setReason(event.currentTarget.value)}
            placeholder={reasonPlaceholder}
            required
            rows={3}
            value={reason}
          />
          <div className="c-admin-reason__hint">
            <span id={reasonDescriptionId}>{reasonDescription}</span>
            <span aria-hidden="true">
              {translateCopy('moderationreasondialog.count', {
                count: codePointLength(reason),
                max: reasonMaxLength,
              })}
            </span>
          </div>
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
        </div>
      </WorkshopOverlayBody>
      <WorkshopOverlayFooter>
        <DialogClose asChild>
          <Button disabled={pending} type="button" variant="outline">
            {translateCopy("moderationreasondialog.cancel")}</Button>
        </DialogClose>
        <Button
          aria-label={`${confirmLabel} ${target.title}`}
          disabled={pending || reason.trim() === ''}
          type="submit"
          variant={confirmVariant}
        >
          {pending ? pendingLabel : confirmLabel}
        </Button>
      </WorkshopOverlayFooter>
    </form>
  );
}
