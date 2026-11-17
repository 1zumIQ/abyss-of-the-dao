'use client';

import type { ComponentPropsWithRef, MouseEvent } from 'react';

export type InPageAnchorProps = Omit<ComponentPropsWithRef<'a'>, 'href'> & {
  /** The id of the element on this page to bring into view. */
  targetId: string;
};

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * A same-page jump that does not add a history entry. A native fragment link pushes an unmarked entry, so
 * Back would first revisit this page and in-app Back links would lose the session they return through.
 * Plain clicks scroll the target into view and move focus to it; modified clicks keep the native fragment
 * behavior, and the href still names the target for assistive technology and copying.
 */
export function InPageAnchor({ targetId, onClick, ...props }: InPageAnchorProps) {
  const jump = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (
      event.defaultPrevented
      || event.button !== 0
      || event.metaKey
      || event.ctrlKey
      || event.shiftKey
      || event.altKey
    ) return;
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
