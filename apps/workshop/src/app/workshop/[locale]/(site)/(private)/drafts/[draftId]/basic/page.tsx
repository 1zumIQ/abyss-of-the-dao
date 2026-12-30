import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';

import { WorkshopImageAdapterProvider } from '@/platform/image/client/provider';
import { messages } from '@/app/workshop/_lib/application-messages';
import { notFound } from 'next/navigation';

import { decodeEditorNavigationSearchParams } from '@daoyuan/editor/authoring/domain';
import {
  BasicInformationForm,
} from '@daoyuan/editor/authoring/ui/editor/basic/BasicInformationForm';

import { QuickCharacterWorkspace } from '@daoyuan/editor/authoring/ui/editor/QuickCharacterWorkspace';
import { quickCharacterEntry } from '@daoyuan/editor/domain/kinds';
import '@daoyuan/editor/authoring/ui/editor/entries/entries.css';
import '@daoyuan/editor/authoring/ui/editor/basic/basic.css';

import { assertWorkshopBrowserJsonSize } from '@daoyuan/workshop-client/server/browser-json';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import {
  loadEditorPageBundle,
} from '../../../../../../_lib/authoring-editor-page';

export function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale) ?? DEFAULT_LOCALE;
    return {
      title: translate(messages, locale, 'metadata.basicInformation'),
    };
  }));
}

export default function DraftBasicPage({ params, searchParams }: {
  params: Promise<{ draftId: string; locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return runPromise(Effect.gen(function* () {
    const route = yield* portStep(() => params);
    const navigation = decodeEditorNavigationSearchParams((yield* portStep(() => searchParams)));
    const bundle = yield* portStep(() => loadEditorPageBundle(route, 'basic'));
    if (!bundle) notFound();
    if (bundle.authoringMode === 'single_character') {
      const entry = bundle.entry;
      if (!entry || !quickCharacterEntry(entry.entry)) notFound();
      const props = assertWorkshopBrowserJsonSize({
        initial: bundle.basic,
        entry,
        assets: bundle.assets,
        editable: bundle.editable,
        navigation,
      });
      return <WorkshopImageAdapterProvider><QuickCharacterWorkspace {...props} /></WorkshopImageAdapterProvider>;
    }
    const props = assertWorkshopBrowserJsonSize({
      initial: bundle.basic,
      initialAssets: bundle.assets,
      editable: bundle.editable,
      focusPointer: navigation.focusPointer,
    });
    return <WorkshopImageAdapterProvider><BasicInformationForm {...props} /></WorkshopImageAdapterProvider>;
  }));
}
