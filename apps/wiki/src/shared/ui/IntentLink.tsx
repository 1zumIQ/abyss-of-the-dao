'use client';

import Link from 'next/link';
import {
  useRef,
  type ComponentPropsWithoutRef,
  type FocusEvent,
  type MouseEvent,
  type TouchEvent,
} from 'react';

export type IntentLinkProps = ComponentPropsWithoutRef<typeof Link> & {
  onIntent: () => void;
};

export function IntentLink({
  onIntent,
  onBlur,
  onFocus,
  onMouseEnter,
  onMouseLeave,
  onTouchStart,
  ...props
}: IntentLinkProps) {
  const suppressCompatibilityMouseIntentRef = useRef(false);

  return (
    <Link
      {...props}
      onBlur={(event: FocusEvent<HTMLAnchorElement>) => {
        suppressCompatibilityMouseIntentRef.current = false;
        onBlur?.(event);
      }}
      onFocus={(event: FocusEvent<HTMLAnchorElement>) => {
        if (!suppressCompatibilityMouseIntentRef.current) {
          onIntent();
        }
        onFocus?.(event);
      }}
      onMouseEnter={(event: MouseEvent<HTMLAnchorElement>) => {
        if (!suppressCompatibilityMouseIntentRef.current) {
          onIntent();
        }
        onMouseEnter?.(event);
      }}
      onMouseLeave={(event: MouseEvent<HTMLAnchorElement>) => {
        suppressCompatibilityMouseIntentRef.current = false;
        onMouseLeave?.(event);
      }}
      onTouchStart={(event: TouchEvent<HTMLAnchorElement>) => {
        suppressCompatibilityMouseIntentRef.current = true;
        onIntent();
        onTouchStart?.(event);
      }}
    />
  );
}
