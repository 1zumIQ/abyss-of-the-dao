'use client';

import type { ReactNode } from 'react';

import { cn } from '@daoyuan/ui/cn';

export type StatePanelProps = Readonly<{
  className?: string;
  icon?: ReactNode;
  /** `error` marks a failure; `neutral` covers missing, locked and empty states. */
  tone?: 'neutral' | 'error';
  eyebrow?: ReactNode;
  title: ReactNode;
  description: ReactNode;
  action?: ReactNode;
  details?: ReactNode;
}>;

/**
 * Full-page status and error layout shared by every app: icon, message and
 * actions above a divider, diagnostics below it. The summary is anchored to the
 * top so expanding the diagnostics only grows the page downward.
 */
export function StatePanel({
  className,
  icon,
  tone = 'neutral',
  eyebrow,
  title,
  description,
  action,
  details,
}: StatePanelProps) {
  return (
    <section
      className={cn('c-state-panel', icon ? 'c-state-panel--illustrated' : undefined, className)}
      data-tone={tone}
    >
      <div className="c-state-panel__summary">
        {icon ? <div className="c-state-panel__icon" aria-hidden="true">{icon}</div> : null}
        {eyebrow ? <p className="c-state-panel__eyebrow">{eyebrow}</p> : null}
        <h1 className="c-state-panel__title">{title}</h1>
        <p className="c-state-panel__description">{description}</p>
        {action ? <div className="c-state-panel__actions">{action}</div> : null}
      </div>
      {details ? <div className="c-state-panel__details">{details}</div> : null}
    </section>
  );
}
