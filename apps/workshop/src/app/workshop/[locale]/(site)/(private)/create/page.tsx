
import { DEFAULT_LOCALE, parseLocale, selectMessage, translate } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { PageIntro } from '@daoyuan/workshop-client/static-ui';

import {
  PackageCreateForm,
} from '@daoyuan/editor/authoring/ui/create/PackageCreateForm';

import {
  loadAuthoringCreatePermissions,
} from '../../../../_lib/authoring-create-page';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return {
    title: translate(messages, locale, 'createMod'),
  };
}

export default async function CreateModPage() {
  const permissions = await loadAuthoringCreatePermissions();
  if (!permissions.canCreateMod) notFound();
  return (
    <div className="l-container l-container--reading l-page">
      <PageIntro
        title={<LocalizedMessage message={selectMessage(messages, 'createMod')} />}
        description={<LocalizedMessage message={selectMessage(messages, 'enterPublicInformationToCreateAWorkAndOpen')} />}
      />
      <PackageCreateForm type="mod" />
    </div>
  );
}
