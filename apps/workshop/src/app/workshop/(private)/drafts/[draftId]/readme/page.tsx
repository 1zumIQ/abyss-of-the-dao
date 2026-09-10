import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import {
  decodeEditorNavigationSearchParams,
} from '@/modules/authoring/domain/editor-navigation';
import {
  ReadmeEditor,
} from '@/modules/authoring/ui/editor/readme/ReadmeEditor';

import '@/modules/authoring/ui/editor/readme/readme.css';

import { assertWorkshopBrowserJsonSize } from '@/platform/browser-json';
import {
  loadEditorPageBundle,
} from '../../../../_lib/authoring-editor-page';

export const metadata: Metadata = { title: 'README · Workshop 编辑器' };

export default async function DraftReadmePage({ params, searchParams }: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { draftId } = await params;
  const navigation = decodeEditorNavigationSearchParams(await searchParams);
  const bundle = await loadEditorPageBundle(draftId);
  if (!bundle) notFound();
  if (bundle.authoringMode === 'single_character') {
    redirect(`/workshop/drafts/${encodeURIComponent(draftId)}/basic`);
  }
  const props = assertWorkshopBrowserJsonSize({
    initial: bundle.getReadme(),
    assets: bundle.assets.assets,
    editable: bundle.editor.permissions.canEdit && !bundle.editor.draft.frozen,
    textPosition: navigation.textPosition,
  });
  return <ReadmeEditor {...props} />;
}
