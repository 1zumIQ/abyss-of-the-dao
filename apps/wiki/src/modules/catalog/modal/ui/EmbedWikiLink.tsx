'use client';
import { messages } from '../messages';
import { useTranslations } from '@daoyuan/i18n/react';

import type { Route } from 'next';
import { ExternalLink } from 'lucide-react';
import { MODAL_FRAME_ACTION_CLASS_NAME } from '@daoyuan/content/modal/frame';

type EmbedWikiLinkProps = {
  href: Route;
};

export function EmbedWikiLink({ href }: EmbedWikiLinkProps) {
  const t = useTranslations(messages);
  return (
    <a
      className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-icon-button c-character-modal__control-btn c-embed-modal__wiki-link`}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t('openInWiki')}
      title={t('openInWiki')}
    >
      <ExternalLink aria-hidden="true" />
    </a>
  );
}
