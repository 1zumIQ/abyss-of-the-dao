
import { DEFAULT_LOCALE, parseLocale, selectMessage, translate } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { CharacterCreateForm } from '@/modules/authoring/ui/create/CharacterCreateForm';

import { loadAuthoringCreatePermissions } from '../../../../../_lib/authoring-create-page';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return {
    title: translate(messages, locale, 'quickCharacterUpload'),
  };
}

export default async function CreateCharacterPage() {
  const permissions = await loadAuthoringCreatePermissions();
  if (!permissions.canCreateMod) notFound();
  return (
    <div className="c-create-page">
      <header className="c-page-head">
        <div className="c-page-head__copy">
          <h1 className="c-page-head__title"><LocalizedMessage message={selectMessage(messages, 'quickCharacterUpload')} /></h1>
          <p className="c-page-head__description"><LocalizedMessage message={selectMessage(messages, 'focusOnCharacterCreationCompleteTheRequiredFieldsTo')} /></p>
        </div>
      </header>
      <CharacterCreateForm />
    </div>
  );
}
