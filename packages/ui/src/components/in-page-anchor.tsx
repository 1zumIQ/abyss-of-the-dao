'use client';

import type { ComponentPropsWithRef, MouseEvent } from 'react';

import { isPlainPrimaryClick } from '@daoyuan/ui/plain-primary-click';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';

export type InPageAnchorProps = Omit<ComponentPropsWithRef<'a'>, 'href'> & {
  /** The id of the element on this page to bring into view. */
  targetId: string;
};

/**
 * A same-page jump that does not add a history entry. A native fragment link pushes an unmarked entry, so
 * Back would first revisit this page and in-app Back links would lose the session they return through.
 * Plain clicks scroll the target into view and move focus to it; modified clicks keep the native fragment
 * behavior, and the href still names the target for assistive technology and copying.
 */
export function InPageAnchor({ targetId, onClick, ...props }: InPageAnchorProps) {
  const jump = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (!isPlainPrimaryClick(event)) return;
    const target = document.getElementById(targetId);
    if (target === null) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
    if (!target.hasAttribute('tabindex') && !target.matches('a[href], button, input, select, textarea')) {
      target.setAttribute('tabindex', '-1');
    }
    target.focus({ preventScroll: true });
  };
  return <a {...props} href={`#${targetId}`} onClick={jump} />;
}
