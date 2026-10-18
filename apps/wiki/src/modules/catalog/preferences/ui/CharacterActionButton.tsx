'use client';

import type { ComponentProps } from 'react';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';

export type CharacterActionButtonSize = 'standard' | 'compact';

type CharacterActionButtonProps = Omit<ComponentProps<typeof Button>, 'size' | 'variant'> & {
  actionSize?: CharacterActionButtonSize;
};

export function CharacterActionButton({
  actionSize = 'standard',
  className,
  type = 'button',
  ...props
}: CharacterActionButtonProps) {
  return (
    <Button
      type={type}
      variant="ghost"
      size="icon"
      className={cn(
        'c-character-action-button',
        `c-character-action-button--${actionSize}`,
        className,
      )}
      {...props}
    />
  );
}
