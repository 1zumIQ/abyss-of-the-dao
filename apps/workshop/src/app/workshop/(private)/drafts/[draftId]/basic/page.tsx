import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import {
  decodeEditorNavigationSearchParams,
} from '@/modules/authoring/domain/editor-navigation';
import {
  BasicInformationForm,
} from '@/modules/authoring/ui/editor/basic/BasicInformationForm';

import { QuickCharacterWorkspace } from '@/modules/authoring/ui/editor/QuickCharacterWorkspace';
import '@/modules/authoring/ui/editor/entries/entries.css';
import '@/modules/authoring/ui/editor/basic/basic.css';

import { assertWorkshopBrowserJsonSize } from '@/platform/browser-json';
import {
  loadEditorPageBundle,
} from '../../../../_lib/authoring-editor-page';

export const metadata: Metadata = { title: '基本信息 · Workshop 编辑器' };

export default async function DraftBasicPage({ params, searchParams }: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { draftId } = await params;
  const navigation = decodeEditorNavigationSearchParams(await searchParams);
  const bundle = await loadEditorPageBundle(draftId);
  if (!bundle) notFound();
  if (bundle.authoringMode === 'single_character') {
    const item = bundle.getEntryList().entries[0];
    const entry = item ? bundle.getEntry(item.entryId) : null;
    if (!entry || entry.entry.type !== 'character') notFound();
    return <QuickCharacterWorkspace {...assertWorkshopBrowserJsonSize({
      initial: bundle.getBasic(),
      entry,
      assets: bundle.assets,
      editable: bundle.editor.permissions.canEdit && !bundle.editor.draft.frozen,
      navigation,
    })} />;
  }
  const props = assertWorkshopBrowserJsonSize({
    initial: bundle.getBasic(),
    initialAssets: bundle.assets,
    editable: bundle.editor.permissions.canEdit && !bundle.editor.draft.frozen,
    focusPointer: navigation.focusPointer,
  });
  return <BasicInformationForm {...props} />;
}
