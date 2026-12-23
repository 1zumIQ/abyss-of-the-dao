'use client';
import { messages } from './messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useLocale } from '@daoyuan/i18n/react';
import {
  ConfirmDialog,
  type ConfirmDialogProps,
} from './ConfirmDialog';

export type HighRiskConfirmationPolicy = Readonly<{
  title: string;
  confirmLabel: string;
  targetLabel: string;
  consequence: string;
  irreversibility: string;
  selfActionWarning?: string;
}>;

function highRiskConfirmationDescription(
  policy: HighRiskConfirmationPolicy, locale: Locale = DEFAULT_LOCALE,
): string {
  const selfWarning = policy.selfActionWarning
    ? translate(messages, locale, "highriskconfirmationdescription.selfActionWarning", { value1: String(policy.selfActionWarning) })
    : '';
  return [
    translate(messages, locale, "highriskconfirmationdescription.target", { value1: String(policy.targetLabel) }),
    translate(messages, locale, "highriskconfirmationdescription.consequence", { value1: String(policy.consequence) }),
    translate(messages, locale, "highriskconfirmationdescription.irreversible", { value1: String(policy.irreversibility) }),
    selfWarning,
  ].filter((sentence) => sentence !== '').join(locale === 'zh' ? '' : ' ');
}

export function HighRiskConfirmDialog({
  busy = false,
  children,
  destructive = true,
  onConfirm,
  onCloseAutoFocus,
  onOpenChange,
  open,
  policy,
}: Readonly<{
  busy?: boolean;
  children?: ConfirmDialogProps['children'];
  destructive?: boolean;
  onConfirm: () => void;
  onCloseAutoFocus?: ConfirmDialogProps['onCloseAutoFocus'];
  onOpenChange: (open: boolean) => void;
  open: boolean;
  policy: HighRiskConfirmationPolicy;
}>) {
  const { locale } = useLocale();
  return (
    <ConfirmDialog
      busy={busy}
      confirmLabel={policy.confirmLabel}
      description={highRiskConfirmationDescription(policy, locale)}
      destructive={destructive}
      onConfirm={onConfirm}
      onCloseAutoFocus={onCloseAutoFocus}
      onOpenChange={onOpenChange}
      open={open}
      title={policy.title}
    >
      {children}
    </ConfirmDialog>
  );
}
