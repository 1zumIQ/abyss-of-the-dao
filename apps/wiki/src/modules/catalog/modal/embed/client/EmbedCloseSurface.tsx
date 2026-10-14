'use client';
import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { postEmbedClose } from '@daoyuan/catalog/embed/ui/modal-bridge';

type EmbedCloseSurfaceProps = {
  title: string;
  description: string;
};

export function EmbedCloseSurface({
  title,
  description,
}: EmbedCloseSurfaceProps) {
  const t = useTranslations(messages);
  return (
    <button
      type="button"
      className="c-embed-close-surface"
      aria-label={t('closeEmbed')}
      onClick={postEmbedClose}
    >
      <span className="c-embed-close-surface__panel">
        <span className="c-embed-close-surface__title">{title}</span>
        <span className="c-embed-close-surface__description">{description}</span>
      </span>
    </button>
  );
}
