'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/display/messages';

import type { ReactNode } from 'react';

import { Badge } from '@daoyuan/ui/badge';
import { cn } from '@daoyuan/ui/cn';
import { RefreshActionButton } from '@/modules/shell/ui/RefreshActionButton';

export type ReviewSectionVariant = 'panel' | 'flat';

export function ReviewSection({
  actions,
  anchorId,
  busy,
  children,
  className,
  count,
  live,
  title,
  variant = 'panel',
}: Readonly<{
  actions?: ReactNode;
  anchorId: string;
  busy?: boolean;
  children: ReactNode;
  className?: string;
  count?: number | null;
  live?: 'polite';
  title: string;
  variant?: ReviewSectionVariant;
}>) {
  const translateCopy = useTranslations(messages);
  const hasActions = actions !== undefined && actions !== null;
  const hasCount = count !== undefined && count !== null;

  return (
    <section
      aria-busy={busy}
      aria-labelledby={`${anchorId}-title`}
      aria-live={live}
      className={cn(
        'c-review-section',
        variant === 'panel' ? 'c-panel' : 'c-review-section--flat',
        className,
      )}
      id={anchorId}
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id={`${anchorId}-title`}>{title}</h2>
        {hasActions || hasCount ? (
          <div className="c-review-section__badges">
            {hasCount ? (
              <Badge variant="outline">
                {translateCopy("reviewshowcasesection.total")}{count} {translateCopy("reviewdecision.items")}
              </Badge>
            ) : null}
            {actions}
          </div>
        ) : null}
      </div>
      <div className="c-panel__body c-review-section__body">{children}</div>
    </section>
  );
}

export function ReviewSkeleton() {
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

export function ReviewErrorNote({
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

export function ReviewEmptyNote({ note }: Readonly<{ note: string }>) {
  return <p className="c-empty-note">{note}</p>;
}
