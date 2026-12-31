'use client';

import { getDaoyuanWikiLegalDocument } from '@daoyuan/auth/contracts';
import { ZONE_PATHS } from '@daoyuan/content/zones';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { DocumentLink } from '@daoyuan/ui/document-link';
import { uiMessages } from '@daoyuan/ui/messages';
import { Settings } from 'lucide-react';
import { useAuth } from '@daoyuan/auth/wiki/client';
import { legalPageMessages } from './legal-messages';

export function LegalHeader() {
  const { locale } = useLocale();
  const t = useTranslations(legalPageMessages);
  const tUi = useTranslations(uiMessages);
  const { openSettings } = useAuth();
  const document = getDaoyuanWikiLegalDocument(locale);

  return (
    <header className="c-legal-site__header">
      <div className="c-legal-site__header-inner">
        <DocumentLink className="c-legal-site__brand" href="/">{t('brand')}</DocumentLink>
        <nav aria-label={t('legalNavigation')}>
          <DocumentLink href={document.href}>{document.title}</DocumentLink>
        </nav>
        <button type="button" className="c-topbar__icon" aria-label={tUi('settings')} aria-haspopup="dialog" onClick={openSettings}>
          <Settings aria-hidden="true" />
        </button>
        <DocumentLink className="c-legal-site__workshop" href={ZONE_PATHS.workshop.basePath}>{t('workshop')}</DocumentLink>
      </div>
    </header>
  );
}
