import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';
import { notFound } from 'next/navigation';

import {
  decodeEditorNavigationSearchParams,
} from '@daoyuan/editor/authoring/domain/editor-navigation';
import {
  BasicInformationForm,
} from '@daoyuan/editor/authoring/ui/editor/basic/BasicInformationForm';

import { QuickCharacterWorkspace } from '@daoyuan/editor/authoring/ui/editor/QuickCharacterWorkspace';
import { quickCharacterEntry } from '@daoyuan/editor/domain/kinds';
import '@daoyuan/editor/authoring/ui/editor/entries/entries.css';
import '@daoyuan/editor/authoring/ui/editor/basic/basic.css';

import { assertWorkshopBrowserJsonSize } from '@daoyuan/workshop-client/server/browser-json';
import {
  loadEditorPageBundle,
} from '../../../../../../_lib/authoring-editor-page';

export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return {
    title: translate(messages, locale, 'metadata.basicInformation'),
  };
}

export default async function DraftBasicPage({ params, searchParams }: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { draftId } = await params;
  const navigation = decodeEditorNavigationSearchParams(await searchParams);
  const bundle = await loadEditorPageBundle(draftId, 'basic');
  if (!bundle) notFound();
  if (bundle.authoringMode === 'single_character') {
    const entry = bundle.entry;
    if (!entry || !quickCharacterEntry(entry.entry)) notFound();
    return <QuickCharacterWorkspace {...assertWorkshopBrowserJsonSize({
      initial: bundle.basic,
      entry,
      assets: bundle.assets,
      editable: bundle.editable,
      navigation,
    })} />;
  }
  const props = assertWorkshopBrowserJsonSize({
    initial: bundle.basic,
    initialAssets: bundle.assets,
    editable: bundle.editable,
    focusPointer: navigation.focusPointer,
  });
  return <BasicInformationForm {...props} />;
}
