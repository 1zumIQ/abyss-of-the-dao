import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';

import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';
import { notFound } from 'next/navigation';

import {
  decodeEditorNavigationSearchParams,
} from '@daoyuan/editor/authoring/domain/editor-navigation';
import {
  ReadmeEditor,
} from '@daoyuan/editor/authoring/ui/editor/readme/ReadmeEditor';

import '@daoyuan/editor/authoring/ui/editor/readme/readme.css';

import { assertWorkshopBrowserJsonSize } from '@daoyuan/workshop-client/server/browser-json';
import {
  loadEditorPageBundle,
} from '../../../../../../_lib/authoring-editor-page';

export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return {
    title: translate(messages, locale, 'metadata.readme'),
  };
}

export default async function DraftReadmePage({ params, searchParams }: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { draftId } = await params;
  const navigation = decodeEditorNavigationSearchParams(await searchParams);
  const bundle = await loadEditorPageBundle(draftId, 'readme');
  if (!bundle) notFound();
  const props = assertWorkshopBrowserJsonSize({
    initial: bundle.readme,
    assets: bundle.assets.assets,
    editable: bundle.editable,
    textPosition: navigation.textPosition,
  });
  return <ReadmeEditor {...props} />;
}
