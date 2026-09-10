import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import {
  decodeEditorNavigationSearchParams,
} from '@/modules/authoring/domain/editor-navigation';
import type {
  WorkshopAuthoringEntryListV1,
} from '@/modules/authoring/domain/editor-read-model';
import {
  EntryWorkspace,
} from '@/modules/authoring/ui/editor/entries/EntryWorkspace';

import '@/modules/authoring/ui/editor/entries/entries.css';

import { assertWorkshopBrowserJsonSize } from '@/platform/browser-json';
import {
  loadEditorPageBundle,
} from '../../../../_lib/authoring-editor-page';

export const metadata: Metadata = { title: '内容条目 · Workshop 编辑器' };

export default async function DraftEntriesPage({ params, searchParams }: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { draftId } = await params;
  const navigation = decodeEditorNavigationSearchParams(await searchParams);
  const bundle = await loadEditorPageBundle(draftId);
  if (!bundle) notFound();
  if (bundle.authoringMode === 'single_character') {
    const search = new URLSearchParams();
    const params = await searchParams;
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === 'string') search.set(key, value);
    }
    redirect(`/workshop/drafts/${encodeURIComponent(draftId)}/basic?${search.toString()}`);
  }
  const list = bundle.getEntryList();
  const requestedEntry = navigation.entryId;
  const selectedId = requestedEntry
    ? list.entries.some((entry: WorkshopAuthoringEntryListV1['entries'][number]) => entry.entryId === requestedEntry)
      ? requestedEntry
      : null
    : list.entries[0]?.entryId ?? null;
  const initialEntry = selectedId ? bundle.getEntry(selectedId) : null;
  const props = assertWorkshopBrowserJsonSize({
    initialList: list,
    initialEntry,
    assets: bundle.assets,
    editable: bundle.editor.permissions.canEdit && !bundle.editor.draft.frozen,
    navigation,
  });
  return <EntryWorkspace {...props} />;
}
