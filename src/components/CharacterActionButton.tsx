import type { ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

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
