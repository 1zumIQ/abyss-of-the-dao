'use client';

import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';
import { PillButton } from '@/shared/ui/PillButton';

export interface GalleryFilterPanelToggleProps {
  isCollapsed: boolean;
  onCollapsedChange: (value: boolean) => void;
}

export function GalleryFilterPanelToggle({
  isCollapsed,
  onCollapsedChange,
}: GalleryFilterPanelToggleProps) {
  const t = useTranslations(messages);
  const label = isCollapsed ? t('expandFilterPanel') : t('collapseFilterPanel');

  return (
    <PillButton
      type="button"
      variant="ghost"
      size="icon"
      className="c-gallery-filter-toggle"
      data-state={isCollapsed ? 'collapsed' : 'expanded'}
      aria-label={label}
      aria-controls="gallery-filter-panel"
      aria-expanded={!isCollapsed}
      onClick={() => onCollapsedChange(!isCollapsed)}
    >
      <span className="c-gallery-filter-toggle__icon-wrap" aria-hidden="true">
        <svg
          className="c-gallery-filter-toggle__icon size-full"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M5 4.5v15" />
          {isCollapsed ? (
            <path d="M10 12h7m-3.5-3.5L17 12l-3.5 3.5" />
          ) : (
            <path d="M17 12h-7m3.5-3.5L10 12l3.5 3.5" />
          )}
        </svg>
      </span>
      <span className="c-gallery-filter-toggle__tooltip" aria-hidden="true">
        {label}
      </span>
    </PillButton>
  );
}
