'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/display/messages';


import type { ReactNode } from 'react';

import { RefreshActionButton } from '@/modules/shell/ui/RefreshActionButton';

/** Submission showcase section matches the release-page c-pub-showcase__section structure: title, count, and flat body. */
export function ReviewShowcaseSection({
  anchorId,
  children,
  count,
  title,
}: Readonly<{
  /** Section anchor ID also prefixes aria-labelledby. */
  anchorId: string;
  children: ReactNode;
  /** Summary count; null hides the count, such as for one README. */
  count?: number | null;
  title: string;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <section
      aria-labelledby={`${anchorId}-title`}
      className="c-pub-showcase__section"
      id={anchorId}
    >
      <div className="c-pub-showcase__head">
        <h2 id={`${anchorId}-title`}>{title}</h2>
        {count === undefined || count === null ? null : (
          <span className="c-pub-showcase__count">{translateCopy("reviewshowcasesection.total")}{count} {translateCopy("reviewdecision.items")}</span>
        )}
      </div>
      {children}
    </section>
  );
}

export function ReviewShowcaseSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="c-pub-showcase__loading"
      role="status"
    >
      <span className="c-skeleton c-pub-showcase__loading-line" />
      <span className="c-skeleton c-pub-showcase__loading-line" />
      <span className="c-skeleton c-pub-showcase__loading-line c-pub-showcase__loading-line--short" />
    </div>
  );
}

export function ReviewShowcaseErrorNote({
  onRetry,
}: Readonly<{ onRetry: () => void }>) {
  const translateCopy = useTranslations(messages);
  return (
    <p className="c-pub-note" role="alert">
      {translateCopy("reviewshowcaseerrornote.thisContentCouldNotBeLoaded")}{' '}
      <RefreshActionButton
        label={translateCopy("reviewshowcaseerrornote.reload")}
        onClick={onRetry}
        size="icon-sm"
        variant="ghost"
      />
    </p>
  );
}

export function ReviewShowcaseEmptyNote({ note }: Readonly<{ note: string }>) {
  return <p className="c-review-empty">{note}</p>;
}
