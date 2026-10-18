import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import {
  decodeEditorNavigationSearchParams,
} from '@/modules/authoring/domain/editor-navigation';
import {
  BasicInformationForm,
} from '@/modules/authoring/ui/editor/basic/BasicInformationForm';

import '@/modules/authoring/ui/editor/basic/basic.css';

import {
  assertAuthoringBrowserProps,
  loadEditorPageBundle,
} from '../../../../_lib/authoring-page';

export const metadata: Metadata = { title: '基本信息 · Workshop 编辑器' };

export default async function DraftBasicPage({ params, searchParams }: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { draftId } = await params;
  const navigation = decodeEditorNavigationSearchParams(await searchParams);
  const bundle = await loadEditorPageBundle(draftId);
  if (!bundle) notFound();
  const props = assertAuthoringBrowserProps({
    initial: bundle.getBasic(),
    initialAssets: bundle.assets,
    editable: bundle.editor.permissions.canEdit && !bundle.editor.draft.frozen,
    focusPointer: navigation.focusPointer,
  });
  return <BasicInformationForm {...props} />;
}
