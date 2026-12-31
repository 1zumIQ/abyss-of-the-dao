'use client';

import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

/** The same compact detail trigger for runtime entries and opening presets. */
export function ConsumerReleaseEntryButton({
  label, children, pending, onShow, onIntent,
}: Readonly<{
  label: string;
  children?: ReactNode;
  pending: boolean;
  onShow(): void;
  /** Mouse movement over a row, excluding scrolling and synthetic touch events. */
  onIntent?(active: boolean): void;
}>) {
  return (
    <button
      className="c-pub-entry__trigger"
      type="button"
      aria-haspopup="dialog"
      aria-disabled={pending || undefined}
      onPointerMove={onIntent && ((event) => { if (!pending && event.pointerType === 'mouse') onIntent(true); })}
      onPointerLeave={onIntent && (() => onIntent(false))}
      onClick={() => { if (!pending) onShow(); }}
    >
      <span className="c-pub-entry__label">{label}</span>
      {children}
      <ChevronRight aria-hidden="true" className="c-pub-entry__chevron" />
    </button>
  );
}
