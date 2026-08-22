'use client';

import { cn } from '@daoyuan/ui/cn';
import { LoaderCircle, type LucideProps } from 'lucide-react';

export type LoadingIconProps = Omit<LucideProps, 'aria-label'>;

/** Decorative progress indicator shared by Workshop pending states. */
export function LoadingIcon({ className, ...props }: LoadingIconProps) {
  return (
    <LoaderCircle
      {...props}
      aria-hidden="true"
      className={cn('animate-spin motion-reduce:animate-none', className)}
      data-slot="loading-icon"
    />
  );
}
