import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { EntryWorkspace } from '@/modules/authoring/ui';
import {
  decodeEditorNavigationSearchParams,
  type WorkshopAuthoringEntryListV1,
} from '@/modules/authoring/domain';

import {
  assertAuthoringBrowserProps,
  loadEditorAssets,
  loadEditorShell,
  loadEntry,
  loadEntryList,
} from '../../../../_lib/authoring-page';

export const metadata: Metadata = { title: '内容条目 · Workshop 编辑器' };

export default async function DraftEntriesPage({ params, searchParams }: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { draftId } = await params;
  const navigation = decodeEditorNavigationSearchParams(await searchParams);
  const [list, assets, editor] = await Promise.all([
    loadEntryList(draftId),
    loadEditorAssets(draftId),
    loadEditorShell(draftId),
  ]);
  if (!list || !assets || !editor) notFound();
  const requestedEntry = navigation.entryId;
  const selectedId = requestedEntry
    ? list.entries.some((entry: WorkshopAuthoringEntryListV1['entries'][number]) => entry.entryId === requestedEntry)
      ? requestedEntry
      : null
    : list.entries[0]?.entryId ?? null;
  const initialEntry = selectedId ? await loadEntry(draftId, selectedId) : null;
  const props = assertAuthoringBrowserProps({
    initialList: list,
    initialEntry,
    assets: assets.assets,
    editable: editor.permissions.canEdit && !editor.draft.frozen,
    navigation,
  });
  return <EntryWorkspace {...props} />;
}
