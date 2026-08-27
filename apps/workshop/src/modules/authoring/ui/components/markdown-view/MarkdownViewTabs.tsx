'use client';

export type MarkdownView = 'source' | 'preview' | 'split';

const SOURCE_AND_PREVIEW_VIEWS = ['source', 'preview'] as const;
const VIEW_LABELS: Readonly<Record<MarkdownView, string>> = {
  source: '原文',
  preview: '预览',
  split: '并排',
};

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
          {VIEW_LABELS[view]}
        </button>
      ))}
    </div>
  );
}
