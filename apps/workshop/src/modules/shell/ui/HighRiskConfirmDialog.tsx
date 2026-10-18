'use client';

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

export function highRiskConfirmationDescription(
  policy: HighRiskConfirmationPolicy,
): string {
  const selfWarning = policy.selfActionWarning
    ? ` 自操作警告：${policy.selfActionWarning}`
    : '';
  return [
    `目标：${policy.targetLabel}。`,
    `后果：${policy.consequence}。`,
    `不可撤销：${policy.irreversibility}。`,
    selfWarning,
  ].join('');
}

export function HighRiskConfirmDialog({
  busy = false,
  destructive = true,
  onConfirm,
  onCloseAutoFocus,
  onOpenChange,
  open,
  policy,
}: Readonly<{
  busy?: boolean;
  destructive?: boolean;
  onConfirm: () => void;
  onCloseAutoFocus?: ConfirmDialogProps['onCloseAutoFocus'];
  onOpenChange: (open: boolean) => void;
  open: boolean;
  policy: HighRiskConfirmationPolicy;
}>) {
  return (
    <ConfirmDialog
      busy={busy}
      confirmLabel={policy.confirmLabel}
      description={highRiskConfirmationDescription(policy)}
      destructive={destructive}
      onConfirm={onConfirm}
      onCloseAutoFocus={onCloseAutoFocus}
      onOpenChange={onOpenChange}
      open={open}
      title={policy.title}
    />
  );
}
