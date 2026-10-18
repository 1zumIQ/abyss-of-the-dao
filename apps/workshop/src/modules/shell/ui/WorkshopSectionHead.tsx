'use client';
import { cn } from '@daoyuan/ui/cn';
import type { ReactNode } from 'react';

export interface WorkshopSectionHeadProps {
  /** Top-right actions such as count badges, switches, and buttons. */
  actions?: ReactNode;
  /** Accessible action-area name when the area has no text context. */
  actionsLabel?: string;
  className?: string;
  /** Compact titles and descriptions for docks, file pickers, and similar chrome. */
  compact?: boolean;
  /** Supporting text below the title. */
  description?: ReactNode;
  descriptionAriaLive?: 'assertive' | 'polite';
  descriptionClassName?: string;
  descriptionId?: string;
  headingId?: string;
  /** Second-row metadata spans the complete width, such as statistics and status messages. */
  meta?: ReactNode;
  title: ReactNode;
  /** Inline title accessory such as type or version badges. */
  titleExtras?: ReactNode;
}

export function WorkshopSectionHead({
  actions,
  actionsLabel,
  className,
  compact = false,
  description,
  descriptionAriaLive,
  descriptionClassName,
  descriptionId,
  headingId,
  meta,
  title,
  titleExtras,
}: WorkshopSectionHeadProps) {
  return (
    <div
      className={cn('c-section-head', className)}
      data-compact={compact || undefined}
      data-meta={meta ? '' : undefined}
    >
      <div className="c-section-head__title">
        <div className="c-section-head__heading">
          <h2 id={headingId}>{title}</h2>
          {titleExtras}
        </div>
        {description !== undefined ? (
          <p
            aria-live={descriptionAriaLive}
            className={cn('c-section-head__description', descriptionClassName)}
            id={descriptionId}
          >
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div aria-label={actionsLabel} className="c-section-head__actions">
          {actions}
        </div>
      ) : null}
      {meta ? (
        <div className="c-section-head__meta">{meta}</div>
      ) : null}
    </div>
  );
}
