import { DAOYUAN_WIKI_LEGAL_DOCUMENTS } from '@daoyuan/auth/contracts';
import type { ReactNode } from 'react';

import './legal.css';

export const dynamic = 'force-static';
export const revalidate = false;

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="c-legal-site">
      <header className="c-legal-site__header">
        <div className="c-legal-site__header-inner">
          <a className="c-legal-site__brand" href="/">道渊 WIKI</a>
          <nav aria-label="法律文件">
            {DAOYUAN_WIKI_LEGAL_DOCUMENTS.map((document) => (
              <a key={document.kind} href={document.href}>{document.title}</a>
            ))}
          </nav>
          <a className="c-legal-site__workshop" href="/workshop">进入 Workshop</a>
        </div>
      </header>
      <main className="c-legal-site__main">{children}</main>
    </div>
  );
}
