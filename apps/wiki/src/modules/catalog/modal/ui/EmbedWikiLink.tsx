'use client';

import type { Route } from 'next';
import { ExternalLink } from 'lucide-react';

type EmbedWikiLinkProps = {
  href: Route;
};

export function EmbedWikiLink({ href }: EmbedWikiLinkProps) {
  return (
    <a
      className="c-icon-button c-character-modal__control-btn c-embed-modal__wiki-link"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="在道渊 WIKI 中打开"
      title="在道渊 WIKI 中打开"
    >
      <ExternalLink aria-hidden="true" />
    </a>
  );
}
