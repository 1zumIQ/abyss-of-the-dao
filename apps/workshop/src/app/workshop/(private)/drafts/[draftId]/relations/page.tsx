import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { decodeEditorNavigationSearchParams } from '@/modules/authoring/domain';
import { RelationsEditor } from '@/modules/authoring/ui';

import {
  assertAuthoringBrowserProps,
  loadEditorRelations,
  loadEditorShell,
} from '../../../../_lib/authoring-page';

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
  const [relations, editor] = await Promise.all([
    loadEditorRelations(draftId),
    loadEditorShell(draftId),
  ]);
  if (!relations || !editor) notFound();
  const props = assertAuthoringBrowserProps({
    initial: relations,
    editable: editor.permissions.canEdit && !editor.draft.frozen,
    packageId: editor.package.packageId,
    focusPointer: navigation.focusPointer,
    focusRelation: navigation.relation && navigation.relationTargetId
      ? { kind: navigation.relation, targetId: navigation.relationTargetId }
      : null,
  });
  return <RelationsEditor {...props} />;
}
