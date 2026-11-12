'use client';

import type { ReactNode } from 'react';
import { ArrowLeft, ChevronDown } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { MODAL_FRAME_ACTION_CLASS_NAME } from '@daoyuan/modal/frame';

import { messages } from './messages';

/**
 * The frame an entry Modal on `ModalEntryLayout` shares with every other one:
 * its back button, its title header and the expand action of its summary.
 */

/** Returns to the Modal target this one was opened from. */
export function ModalEntryBackButton({ onClick }: { onClick: () => void }) {
  const t = useTranslations(messages);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-icon-button c-character-modal__control-btn c-character-modal__back-btn`}
      aria-label={t('returnToPreviousItem')}
      onClick={onClick}
    >
      <ArrowLeft aria-hidden="true" className="size-5" />
    </Button>
  );
}

/**
 * Reveals the entry's content below its summary: a labelled pill on the
 * title's axis, an icon-only round button on phones.
 */
export function ModalEntryExpandButton({ onClick }: { onClick: () => void }) {
  const t = useTranslations(messages);
  return (
    <button
      type="button"
      className="c-modal-entry__read-toggle"
      aria-label={t('expandEntryContent')}
      title={t('expandEntryContent')}
      onClick={onClick}
    >
      <span className="c-modal-entry__read-toggle-text" aria-hidden="true">{t('readEntryContent')}</span>
      <ChevronDown aria-hidden="true" className="c-modal-entry__read-toggle-icon" />
    </button>
  );
}

/** The entry's title with its badges, and the summary's actions when it has any. */
export function ModalEntryHeader({
  title,
  badges,
  actions,
}: {
  title: ReactNode;
  badges: ReactNode;
  actions?: ReactNode;
}) {
  const t = useTranslations(messages);
  return (
    <header className="c-character-modal__header">
      <div className="c-character-modal__title-stack">
        <div className="c-character-modal__title-row c-lore-modal__title-row">
          <h2 className="c-lore-modal__title">{title}</h2>
          <div className="c-character-detail__meta-badges c-lore-modal__badges" aria-label={t('entryProperties')}>
            {badges}
          </div>
        </div>
      </div>
      {actions ? <span className="c-modal-entry__summary-actions">{actions}</span> : null}
    </header>
  );
}
