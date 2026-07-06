import type { Route } from 'next';

type EmbedWikiLinkProps = {
  href: Route;
};

export function EmbedWikiLink({ href }: EmbedWikiLinkProps) {
  return (
    <a
      className="c-embed-modal__wiki-link"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="在道渊 WIKI 中打开"
    >
      WIKI
    </a>
  );
}
