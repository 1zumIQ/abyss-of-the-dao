'use client';

import type { ReactNode } from 'react';

/** The badge, title and extra rows that open every release entry, style and preset modal. */
export function EntryModalSummaryHead({
  children,
  kindLabel,
  title,
  titleClassName = '',
}: Readonly<{
  children?: ReactNode;
  kindLabel: string;
  title: string;
  titleClassName?: string;
}>) {
  return (
    <header className="c-workshop-modal__header">
      <span className="c-workshop-modal__badge">{kindLabel}</span>
      <h1 className={`c-workshop-modal__title ${titleClassName}`.trim()}>{title}</h1>
      {children}
    </header>
  );
}
