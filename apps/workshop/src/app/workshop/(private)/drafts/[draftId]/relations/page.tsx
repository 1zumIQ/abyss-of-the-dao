import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import {
  decodeEditorNavigationSearchParams,
} from '@/modules/authoring/domain/editor-navigation';
import {
  RelationsEditor,
} from '@/modules/authoring/ui/editor/relations/RelationsEditor';

import '@/modules/authoring/ui/editor/relations/relations.css';

import { assertWorkshopBrowserJsonSize } from '@/platform/browser-json';
import {
  loadEditorPageBundle,
} from '../../../../_lib/authoring-editor-page';

export const metadata: Metadata = { title: '依赖与冲突 · Workshop 编辑器' };

export default async function DraftRelationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ draftId }, navigation] = await Promise.all([
    params,
    searchParams.then(decodeEditorNavigationSearchParams),
  ]);
  const bundle = await loadEditorPageBundle(draftId);
  if (!bundle) notFound();
  if (bundle.authoringMode === 'single_character') {
    redirect(`/workshop/drafts/${encodeURIComponent(draftId)}/basic`);
  }
  const { editor } = bundle;
  const props = assertWorkshopBrowserJsonSize({
    initial: bundle.getRelations(),
    editable: editor.permissions.canEdit && !editor.draft.frozen,
    packageId: editor.package.packageId,
    focusPointer: navigation.focusPointer,
    focusRelation: navigation.relation && navigation.relationTargetId
      ? { kind: navigation.relation, targetId: navigation.relationTargetId }
      : null,
  });
  return <RelationsEditor {...props} />;
}
