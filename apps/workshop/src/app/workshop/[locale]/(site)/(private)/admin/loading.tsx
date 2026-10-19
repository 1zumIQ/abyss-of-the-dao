'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';
import '@/modules/administration/ui/administration.css';
import { AppEntranceHold } from '@daoyuan/ui/app-entrance';

export default function WorkshopAdministrationLoading() {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-admin-page l-container l-stack l-stack--lg" role="status" aria-label={translateCopy("loadingAdministrationArea2")}>
      <AppEntranceHold />
      <header className="c-page-head" aria-hidden="true">
        <div className="c-page-head__copy">
          <span className="c-skeleton c-admin-skel__head" />
          <span className="c-skeleton c-admin-skel__description" />
        </div>
        <span className="c-skeleton c-admin-skel__tabs" />
      </header>
      <span className="c-skeleton c-admin-skel__panel" aria-hidden="true" />
      <span className="c-skeleton c-admin-skel__row" aria-hidden="true" />
      <span className="c-skeleton c-admin-skel__row" aria-hidden="true" />
      <span className="sr-only">{translateCopy('loadingAdministrationArea')}</span>
    </div>
  );
}
