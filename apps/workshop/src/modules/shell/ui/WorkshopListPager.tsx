'use client';
import { useLocale } from '@daoyuan/i18n/react';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { messages } from '@/modules/shell/ui/messages';
import type { ReactNode } from 'react';

const pagerButtonClass = Object.freeze({
  ghost: 'c-button c-button--ghost c-button--sm',
  outline: 'c-button c-button--outline',
} satisfies Readonly<Record<'ghost' | 'outline', string>>);

function getPagerLabels(locale: Locale = DEFAULT_LOCALE) {
  return Object.freeze({
  page: Object.freeze({ next: translate(messages, locale, "pagerlabels.nextPage"), previous: translate(messages, locale, "pagerlabels.previousPage") }),
  segment: Object.freeze({ next: translate(messages, locale, "pagerlabels.nextSection"), previous: translate(messages, locale, "pagerlabels.previousSection") }),
} satisfies Readonly<Record<'page' | 'segment', Readonly<{ next: string; previous: string }>>>);
}


/** Shared administration, review, and directory pager shows previous/next together and disables them while reading. Hide a single-page pager without a caption so it occupies no layout space. */
export function WorkshopListPager({
  ariaLabel,
  caption,
  labels = 'page',
  nextAvailable,
  onNext,
  onPrevious,
  pending = false,
  previousAvailable,
  variant = 'outline',
}: Readonly<{
  /** Left-side count caption, such as Showing N of T. A caption keeps single-page pagination visible. */
  caption?: ReactNode;
  labels?: keyof ReturnType<typeof getPagerLabels>;
  /** Accessible pager name follows the owning page's existing region name. */
  ariaLabel?: string;
  nextAvailable: boolean;
  onNext(): void;
  onPrevious(): void;
  pending?: boolean;
  previousAvailable: boolean;
  /** outline is the administration/review default; ghost is the secondary variant in directory modals. */
  variant?: keyof typeof pagerButtonClass;
}>) {
  const { locale } = useLocale();
  if (!previousAvailable && !nextAvailable && !caption) return null;
  return (
    <div
      aria-label={ariaLabel}
      className={`c-list-pagination c-list-pagination--${variant}`}
    >
      {caption ? <span className="c-list-pagination__caption">{caption}</span> : null}
      <div className="c-list-pagination__actions">
        <button
          className={pagerButtonClass[variant]}
          disabled={!previousAvailable || pending}
          onClick={onPrevious}
          type="button"
        >
          {getPagerLabels(locale)[labels].previous}
        </button>
        <button
          className={pagerButtonClass[variant]}
          disabled={!nextAvailable || pending}
          onClick={onNext}
          type="button"
        >
          {getPagerLabels(locale)[labels].next}
        </button>
      </div>
    </div>
  );
}
