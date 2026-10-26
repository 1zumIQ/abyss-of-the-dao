'use client';
import { Button } from '@daoyuan/ui/button';
import { RefreshCw } from 'lucide-react';
import type { ComponentProps } from 'react';

import { LoadingIcon } from '@daoyuan/ui/loading-icon';

type RefreshActionButtonProps = Readonly<{
  disabled?: boolean;
  label: string;
  onClick: () => void | Promise<unknown>;
  pending?: boolean;
  pendingLabel?: string;
  presentation?: 'icon' | 'label';
  size?: 'icon' | 'icon-sm';
  variant?: ComponentProps<typeof Button>['variant'];
}>;

export function RefreshActionButton({
  disabled = false,
  label,
  onClick,
  pending = false,
  pendingLabel = label,
  presentation = 'icon',
  size = 'icon',
  variant = 'outline',
}: RefreshActionButtonProps) {
  const currentLabel = pending ? pendingLabel : label;
  const icon = pending
    ? <LoadingIcon data-icon="inline-start" />
    : <RefreshCw aria-hidden="true" data-icon="inline-start" />;

  if (presentation === 'label') {
    return (
      <Button
        aria-busy={pending || undefined}
        disabled={disabled || pending}
        onClick={() => { void onClick(); }}
        type="button"
        variant={variant}
      >
        {icon}
        {currentLabel}
      </Button>
    );
  }

  return (
    <Button
      aria-busy={pending || undefined}
      aria-label={currentLabel}
      disabled={disabled || pending}
      onClick={() => { void onClick(); }}
      size={size}
      title={currentLabel}
      type="button"
      variant={variant}
    >
      {icon}
    </Button>
  );
}
