'use client';

import { getDaoyuanWikiLegalDocument } from '@daoyuan/auth/contracts';
import { LanguageSelect } from '@daoyuan/ui/language-select';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { legalPageMessages } from './legal-messages';

export function LegalHeader() {
  const { locale } = useLocale();
  const t = useTranslations(legalPageMessages);
  const document = getDaoyuanWikiLegalDocument(locale);

  return (
    <header className="c-legal-site__header">
      <div className="c-legal-site__header-inner">
        <a className="c-legal-site__brand" href="/">{t('brand')}</a>
        <nav aria-label={t('legalNavigation')}>
          <a href={document.href}>{document.title}</a>
        </nav>
        <LanguageSelect />
        <a className="c-legal-site__workshop" href="/workshop">{t('workshop')}</a>
      </div>
    </header>
  );
}
