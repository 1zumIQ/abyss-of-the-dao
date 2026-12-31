'use client';

import type { ReactNode } from 'react';

/**
 * One icon slot that cross-fades between states, such as Copy and Copied. Every icon stays mounted in the same
 * cell, so the change is a transition: it runs only when `current` changes, never when the control renders again,
 * and it plays back when the state returns. The utilities stack the icons and show the current one; motion.css adds
 * the movement. Decorative; the control's own label names the state.
 */
export function IconSwap<State extends string>({ current, icons }: Readonly<{
  current: State;
  icons: Readonly<Record<State, ReactNode>>;
}>) {
  return (
    <span aria-hidden="true" className="inline-grid flex-none place-items-center">
      {(Object.keys(icons) as State[]).map((state) => (
        <span className="c-icon-swap__icon col-start-1 row-start-1 grid opacity-0 data-current:opacity-100" data-current={state === current || undefined} key={state}>
          {icons[state]}
        </span>
      ))}
    </span>
  );
}
