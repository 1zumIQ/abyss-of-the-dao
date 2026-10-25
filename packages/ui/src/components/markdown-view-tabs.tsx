'use client';
import { defineMessages } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';

const messages = defineMessages({
  en: { source: 'Source', preview: 'Preview', split: 'Side by side' },
  zh: { source: '原文', preview: '预览', split: '并排' },
});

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
