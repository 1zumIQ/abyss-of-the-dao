'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';
import '@daoyuan/workshop-governance/administration/ui/administration.css';
import { AppEntranceHold } from '@daoyuan/ui/app-entrance';
import { PageIntroSkeleton } from '@daoyuan/workshop-client/static-ui';

export default function WorkshopAdministrationLoading() {
  const translateCopy = useTranslations(messages);
  return (
    <div className="l-container l-page" role="status" aria-label={translateCopy("loadingAdministrationArea2")}>
      <AppEntranceHold />
      <PageIntroSkeleton mobileHidden actions={<span className="c-skeleton c-admin-skel__tabs" />} />
      <span className="c-skeleton c-admin-skel__panel" aria-hidden="true" />
      <span className="c-skeleton c-admin-skel__row" aria-hidden="true" />
      <span className="c-skeleton c-admin-skel__row" aria-hidden="true" />
      <span className="sr-only">{translateCopy('loadingAdministrationArea')}</span>
    </div>
  );
}
