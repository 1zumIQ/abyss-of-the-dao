
import { DEFAULT_LOCALE, parseLocale, selectMessage, translate } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import {
  PackageCreateForm,
} from '@/modules/authoring/ui/create/PackageCreateForm';

import { loadAuthoringCreatePermissions } from '../../../../../_lib/authoring-create-page';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return {
    title: translate(messages, locale, 'createOfficialDlc'),
  };
}

export default async function CreateDlcPage() {
  const permissions = await loadAuthoringCreatePermissions();
  if (!permissions.canCreateDlc) notFound();
  return (
    <div className="c-create-page">
      <header className="c-page-head">
        <div className="c-page-head__copy">
          <h1 className="c-page-head__title"><LocalizedMessage message={selectMessage(messages, 'createOfficialDlc')} /></h1>
          <p className="c-page-head__description">
            <LocalizedMessage message={selectMessage(messages, 'enterPublicInformationToCreateAWorkAndOpen')} /></p>
        </div>
      </header>
      <PackageCreateForm type="dlc" />
    </div>
  );
}
