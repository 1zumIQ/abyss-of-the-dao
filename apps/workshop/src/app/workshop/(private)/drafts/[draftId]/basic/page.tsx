import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { BasicInformationForm } from '@/modules/authoring/ui';
import { decodeEditorNavigationSearchParams } from '@/modules/authoring/domain';

import {
  assertAuthoringBrowserProps,
  loadEditorBasic,
  loadEditorShell,
} from '../../../../_lib/authoring-page';

export const metadata: Metadata = { title: '基本信息 · Workshop 编辑器' };

export default async function DraftBasicPage({ params, searchParams }: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { draftId } = await params;
  const navigation = decodeEditorNavigationSearchParams(await searchParams);
  const [basic, editor] = await Promise.all([loadEditorBasic(draftId), loadEditorShell(draftId)]);
  if (!basic || !editor) notFound();
  const props = assertAuthoringBrowserProps({
    initial: basic,
    editable: editor.permissions.canEdit && !editor.draft.frozen,
    focusPointer: navigation.focusPointer,
  });
  return <BasicInformationForm {...props} />;
}
