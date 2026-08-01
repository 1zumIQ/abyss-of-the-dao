'use client';

import Link from 'next/link';
import type {
  ComponentPropsWithoutRef,
  FocusEvent,
  MouseEvent,
  TouchEvent,
} from 'react';

export type IntentLinkProps = ComponentPropsWithoutRef<typeof Link> & {
  onIntent: () => void;
};

export function IntentLink({
  onIntent,
  onFocus,
  onMouseEnter,
  onTouchStart,
  ...props
}: IntentLinkProps) {
  return (
    <Link
      {...props}
      onFocus={(event: FocusEvent<HTMLAnchorElement>) => {
        onIntent();
        onFocus?.(event);
      }}
      onMouseEnter={(event: MouseEvent<HTMLAnchorElement>) => {
        onIntent();
        onMouseEnter?.(event);
      }}
      onTouchStart={(event: TouchEvent<HTMLAnchorElement>) => {
        onIntent();
        onTouchStart?.(event);
      }}
    />
  );
}
