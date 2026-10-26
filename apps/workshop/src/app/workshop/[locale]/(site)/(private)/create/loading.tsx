'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';
import { AppEntranceHold } from '@daoyuan/ui/app-entrance';
import { PageIntroSkeleton } from '@daoyuan/workshop-client/static-ui';
export default function CreatePackageLoading() {
  const translateCopy = useTranslations(messages);
  return (
    <div className="l-container l-container--reading l-page" role="status" aria-label={translateCopy("checkingCreationPermissions")}>
      <AppEntranceHold />
      <PageIntroSkeleton />
      <div className="c-package-create-form l-stack l-stack--lg" aria-hidden="true">
        <div className="c-skeleton c-create-loading__identity" />
        {Array.from({ length: 2 }, (_, index) => (
          <div className="l-stack" key={index}>
            <div className="c-skeleton c-create-loading__label" />
            <div className="c-skeleton c-create-loading__input" />
          </div>
        ))}
        <div className="c-package-create-form__footer">
          <div className="c-skeleton c-create-loading__description" />
          <div className="c-skeleton c-create-loading__action" />
        </div>
      </div>
      <span className="sr-only">{translateCopy('checkingCreationPermissions')}</span>
    </div>
  );
}
