'use client';

import type { ComponentProps } from 'react';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';

export type PillButtonProps = ComponentProps<typeof Button>;

/* Wiki frontend action button: shadcn Button variants and sizes with the
   user-facing capsule radius. Use this instead of Button on reader-facing
   surfaces; icon-only sizes render as circles. */
export function PillButton({ className, ...props }: PillButtonProps) {
  return <Button className={cn('c-pill-button', className)} {...props} />;
}
