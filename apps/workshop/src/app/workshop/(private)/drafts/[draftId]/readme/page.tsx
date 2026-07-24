import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { ReadmeEditor } from '@/modules/authoring/ui';
import { decodeEditorNavigationSearchParams } from '@/modules/authoring/domain';

import {
  assertAuthoringBrowserProps,
  loadEditorAssets,
  loadEditorReadme,
  loadEditorShell,
} from '../../../../_lib/authoring-page';

export const metadata: Metadata = { title: 'README · Workshop 编辑器' };

export default async function DraftReadmePage({ params, searchParams }: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { draftId } = await params;
  const navigation = decodeEditorNavigationSearchParams(await searchParams);
  const [readme, assets, editor] = await Promise.all([
    loadEditorReadme(draftId),
    loadEditorAssets(draftId),
    loadEditorShell(draftId),
  ]);
  if (!readme || !assets || !editor) notFound();
  const props = assertAuthoringBrowserProps({
    initial: readme,
    assets: assets.assets,
    editable: editor.permissions.canEdit && !editor.draft.frozen,
    textPosition: navigation.textPosition,
  });
  return <ReadmeEditor {...props} />;
}
