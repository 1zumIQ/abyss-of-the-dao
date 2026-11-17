'use client';

import type { ReactNode } from 'react';
import { LoadingSkeleton } from './LoadingSkeleton';

/**
 * Covers a positioned panel while its region navigates. It fills the panel's
 * existing box, so the page keeps its layout, and it appears only after a
 * short delay, so a prefetched navigation never flashes a skeleton.
 */
export function RegionPendingOverlay({
  children,
  variant = 'content',
}: {
  children: ReactNode;
  variant?: 'content' | 'fill';
}) {
  return (
    <div className={`c-region-pending c-region-pending--${variant}`} aria-hidden="true">
      {children}
    </div>
  );
}

const TEXT_LINES = ['full', 'full', 'long', 'full', 'medium', 'full', 'long', 'short'] as const;

/** A reader panel's hero, separator and body text. */
export function ReaderPendingSkeleton({ badgesFirst = false }: { badgesFirst?: boolean }) {
  const badges = (
    <div className="c-character-detail__meta-badges">
      <LoadingSkeleton className="c-region-pending__badge" />
      <LoadingSkeleton className="c-region-pending__badge c-region-pending__badge--wide" />
    </div>
  );
  return (
    <>
      <div className="c-character-detail__hero">
        <div className="c-character-detail__title-stack">
          {badgesFirst ? badges : null}
          <LoadingSkeleton className="c-region-pending__title" />
          <LoadingSkeleton className="c-region-pending__intro" />
        </div>
        {badgesFirst ? null : badges}
      </div>
      <div className="c-character-detail__separator">
        <div className="c-character-detail__separator-line" />
        <span className="c-character-detail__separator-icon">✦</span>
        <div className="c-character-detail__separator-line" />
      </div>
      <div className="c-region-pending__lines">
        {TEXT_LINES.map((width, index) => (
          <LoadingSkeleton
            className={`c-region-pending__line c-region-pending__line--${width}`}
            key={index}
          />
        ))}
      </div>
    </>
  );
}
