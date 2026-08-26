import {
  DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE,
  DAOYUAN_WIKI_LEGAL_VERSION,
  type DaoyuanWikiLegalDocument,
} from '@daoyuan/auth/contracts';
import type { ReactNode } from 'react';

export function LegalDocument({
  children,
  document,
  summary,
}: Readonly<{
  children: ReactNode;
  document: DaoyuanWikiLegalDocument;
  summary: string;
}>) {
  return (
    <article className="c-legal-document">
      <header className="c-legal-document__header">
        <p className="c-legal-document__eyebrow">道渊 WIKI · Workshop</p>
        <h1>{document.title}</h1>
        <p className="c-legal-document__summary">{summary}</p>
        <dl className="c-legal-document__metadata">
          <div>
            <dt>版本</dt>
            <dd>{DAOYUAN_WIKI_LEGAL_VERSION}</dd>
          </div>
          <div>
            <dt>生效日期</dt>
            <dd>{DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE}</dd>
          </div>
        </dl>
      </header>
      <div className="c-legal-document__body">{children}</div>
      <footer className="c-legal-document__footer">
        <p>如对本文件有疑问，请通过道渊 WIKI 对外公布的联系渠道联系维护者。</p>
      </footer>
    </article>
  );
}
