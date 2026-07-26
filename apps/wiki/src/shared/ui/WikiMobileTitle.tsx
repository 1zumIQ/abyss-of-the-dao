import type { ReactNode } from 'react';

export function WikiMobileTitle({ children }: { children: ReactNode }) {
  return (
    <span className="c-wiki-mobile-title">
      <span className="c-wiki-mobile-title__brand">道渊 WIKI</span>
      <span className="c-wiki-mobile-title__divider" aria-hidden="true" />
      <span className="c-wiki-mobile-title__page">{children}</span>
    </span>
  );
}
