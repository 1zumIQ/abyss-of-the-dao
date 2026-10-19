import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import { publicPageRoute } from '@/platform/navigation/public-page-route';

import type { Metadata } from 'next';

import { messages } from '@/modules/shell/application-messages';
import { notFound, redirect } from 'next/navigation';

import {
  decodeEditorNavigationSearchParams,
} from '@/modules/authoring/domain/editor-navigation';
import {
  EntryWorkspace,
} from '@/modules/authoring/ui/editor/entries/EntryWorkspace';

import '@/modules/authoring/ui/editor/entries/entries.css';

import { assertWorkshopBrowserJsonSize } from '@/platform/browser-json';
import {
  loadEditorPageBundle,
} from '../../../../../../_lib/authoring-editor-page';

export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return {
    title: translate(messages, locale, 'metadata.contentEntries'),
  };
}

export default async function DraftEntriesPage({ params, searchParams }: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { draftId } = await params;
  const navigation = decodeEditorNavigationSearchParams(await searchParams);
  const bundle = await loadEditorPageBundle(draftId, 'entries', navigation.entryId ?? undefined);
  if (!bundle) notFound();
  if (bundle.authoringMode === 'single_character') {
    const search = new URLSearchParams();
    const params = await searchParams;
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === 'string') search.set(key, value);
    }
    redirect(publicPageRoute(`/workshop/drafts/${encodeURIComponent(draftId)}/basic?${search.toString()}`));
  }
  const props = assertWorkshopBrowserJsonSize({
    initialList: bundle.entryList,
    initialEntry: bundle.selectedEntry,
    assets: bundle.assets,
    editable: bundle.editable,
    navigation,
  });
  return <EntryWorkspace {...props} />;
}
