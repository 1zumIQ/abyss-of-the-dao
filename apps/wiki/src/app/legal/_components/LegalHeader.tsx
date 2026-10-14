'use client';

import { getDaoyuanWikiLegalDocument } from '@daoyuan/auth/contracts';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';
import { Settings } from 'lucide-react';
import { useAuth } from '@/modules/auth/client/AuthProvider';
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
        <a className="c-legal-site__brand" href="/">{t('brand')}</a>
        <nav aria-label={t('legalNavigation')}>
          <a href={document.href}>{document.title}</a>
        </nav>
        <button type="button" className="c-topbar__icon" aria-label={tUi('settings')} aria-haspopup="dialog" onClick={openSettings}>
          <Settings aria-hidden="true" />
        </button>
        <a className="c-legal-site__workshop" href="/workshop">{t('workshop')}</a>
      </div>
    </header>
  );
}
