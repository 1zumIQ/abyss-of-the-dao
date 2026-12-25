import {
  getDaoyuanWikiLegalDocument,
  DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE,
  DAOYUAN_WIKI_LEGAL_VERSION,
} from '@daoyuan/auth/contracts';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { legalPageMessages } from './legal-messages';
import type { ReactNode } from 'react';

export function LegalDocument({
  children,
  locale,
  summary,
}: Readonly<{
  children: ReactNode;
  locale: Locale;
  summary: string;
}>) {
  const t = (key: keyof typeof legalPageMessages.en) => translate(legalPageMessages, locale, key);
  const document = getDaoyuanWikiLegalDocument(locale);
  return (
    <article className="c-legal-document">
      <header className="c-legal-document__header">
        <p className="c-legal-document__eyebrow">{t('eyebrow')}</p>
        <h1>{document.title}</h1>
        <p className="c-legal-document__summary">{summary}</p>
        <dl className="c-legal-document__metadata">
          <div>
            <dt>{t('version')}</dt>
            <dd>{DAOYUAN_WIKI_LEGAL_VERSION}</dd>
          </div>
          <div>
            <dt>{t('effectiveDate')}</dt>
            <dd>{DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE}</dd>
          </div>
        </dl>
      </header>
      <div className="c-legal-document__body">{children}</div>
    </article>
  );
}
