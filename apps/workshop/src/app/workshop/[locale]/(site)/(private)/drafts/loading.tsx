'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';
import '@daoyuan/editor/authoring/ui/editor/editor.css';
import { AppEntranceHold } from '@daoyuan/ui/app-entrance';

export default function DraftEditorLoading() {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-ed-shell l-container" role="status" aria-label={translateCopy("loadingDraft2")}>
      <AppEntranceHold />
      <aside className="c-ed-side" aria-hidden="true">
        <div className="c-ed-side__body">
          <div className="c-skeleton c-ed-loading__title" />
          <div className="c-ed-nav__list">
            {Array.from({ length: 6 }, (_, index) => (
              <div className="c-skeleton c-ed-nav__link" key={index} />
            ))}
          </div>
        </div>
      </aside>
      <div className="c-ed-content" aria-hidden="true">
        <div className="c-skeleton c-ed-loading__panel" />
      </div>
      <span className="sr-only">{translateCopy('loadingDraft')}</span>
    </div>
  );
}
