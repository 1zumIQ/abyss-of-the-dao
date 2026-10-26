import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';

import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';
import { notFound } from 'next/navigation';

import {
  decodeEditorNavigationSearchParams,
} from '@daoyuan/editor/authoring/domain/editor-navigation';
import {
  EntryWorkspace,
} from '@daoyuan/editor/authoring/ui/editor/entries/EntryWorkspace';

import '@daoyuan/editor/authoring/ui/editor/entries/entries.css';

import { assertWorkshopBrowserJsonSize } from '@daoyuan/workshop-client/server/browser-json';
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
  const search = await searchParams;
  const navigation = decodeEditorNavigationSearchParams(search);
  // Entry validation links keep their selection when the draft edits entries elsewhere.
  const bundle = await loadEditorPageBundle(draftId, 'entries', navigation.entryId ?? undefined, search);
  if (!bundle) notFound();
  const props = assertWorkshopBrowserJsonSize({
    initialList: bundle.entryList,
    initialEntry: bundle.selectedEntry,
    assets: bundle.assets,
    editable: bundle.editable,
    navigation,
  });
  return <EntryWorkspace {...props} />;
}
