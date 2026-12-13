
import { DEFAULT_LOCALE, parseLocale, selectMessage, translate } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { PageIntro } from '@daoyuan/workshop-client/static-ui';

import { CharacterCreateForm } from '@daoyuan/editor/authoring/ui/create/CharacterCreateForm';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { loadAuthoringCreatePermissions } from '../../../../../_lib/authoring-create-page';

export const dynamic = 'force-dynamic';
export function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale) ?? DEFAULT_LOCALE;
    return {
      title: translate(messages, locale, 'quickCharacterUpload'),
    };
  }));
}

export default function CreateCharacterPage() {
  return runPromise(Effect.gen(function* () {
    const permissions = yield* portStep(() => loadAuthoringCreatePermissions());
    if (!permissions.canCreateMod) notFound();
    return (
      <div className="l-container l-container--reading l-page">
        <PageIntro
          title={<LocalizedMessage message={selectMessage(messages, 'quickCharacterUpload')} />}
          description={<LocalizedMessage message={selectMessage(messages, 'focusOnCharacterCreationCompleteTheRequiredFieldsTo')} />}
        />
        <CharacterCreateForm />
      </div>
    );
  }));
}
