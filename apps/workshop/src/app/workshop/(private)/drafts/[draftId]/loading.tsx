'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';
export default function DraftEditorSectionLoading() {
  const translateCopy = useTranslations(messages);
  return (
    <div
      className="c-ed-section-loading"
      role="status"
      aria-live="polite"
      aria-label={translateCopy("openingEditorSection2")}
    >
      <span className="c-ed-section-loading__content">
        <span className="c-ed-section-loading__indicator" aria-hidden="true" />
        <span>{translateCopy('openingEditorSection')}</span>
      </span>
    </div>
  );
}
