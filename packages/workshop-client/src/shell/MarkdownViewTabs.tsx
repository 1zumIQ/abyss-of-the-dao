'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './markdown-view-messages';

export type MarkdownView = 'source' | 'preview' | 'split';

const SOURCE_AND_PREVIEW_VIEWS = ['source', 'preview'] as const;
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
  const copy = useTranslations(messages);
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
          {copy(view)}
        </button>
      ))}
    </div>
  );
}
