'use client';
import { DocumentLink } from '@daoyuan/ui/document-link';
import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';

import type { Route } from 'next';
import { ExternalLink } from 'lucide-react';
import { MODAL_FRAME_ACTION_CLASS_NAME } from '@daoyuan/modal/frame';

type EmbedWikiLinkProps = {
  href: Route;
  /** The surface's own control class, in place of the character Modal's. */
  className?: string;
};

export function EmbedWikiLink({ href, className = 'c-icon-button c-character-modal__control-btn' }: EmbedWikiLinkProps) {
  const t = useTranslations(messages);
  return (
    <DocumentLink
      className={`${MODAL_FRAME_ACTION_CLASS_NAME} ${className} c-embed-modal__wiki-link`}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t('openInWiki')}
      title={t('openInWiki')}
    >
      <ExternalLink aria-hidden="true" />
    </DocumentLink>
  );
}
