'use client';
import { useLocale } from '@daoyuan/i18n/react';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { messages } from '@/modules/authoring/ui/messages';

export type MarkdownView = 'source' | 'preview' | 'split';

const SOURCE_AND_PREVIEW_VIEWS = ['source', 'preview'] as const;
function getViewLabels(locale: Locale = DEFAULT_LOCALE): Readonly<Record<MarkdownView, string>> {
  return {
  source: translate(messages, locale, "viewLabels.source"),
  preview: translate(messages, locale, "viewLabels.preview"),
  split: translate(messages, locale, "viewLabels.sideBySide"),
};
}



export function MarkdownViewTabs({
  label,
  onChange,
  value,
  views = SOURCE_AND_PREVIEW_VIEWS,
}: Readonly<{
  label: string;
  onChange: (view: MarkdownView) => void;
  value: MarkdownView;
  views?: readonly MarkdownView[];
}>) {
  const { locale } = useLocale();
  return (
    <div className="c-segmented" role="group" aria-label={label}>
      {views.map((view) => (
        <button
          key={view}
          type="button"
          className={`c-segmented__item${view === 'split' ? ' c-markdown-view-tabs__split' : ''}`}
          aria-pressed={value === view}
          onClick={() => onChange(view)}
        >
          {getViewLabels(locale)[view]}
        </button>
      ))}
    </div>
  );
}
