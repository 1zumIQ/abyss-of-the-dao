import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import { decodeEditorNavigationSearchParams } from '@/modules/authoring/domain/editor-navigation';
import { OpeningPresetsWorkspace } from '@/modules/authoring/ui/editor/opening-presets/OpeningPresetsWorkspace';
import { entryIdSchema } from '@/modules/content/domain/primitives';
import { assertWorkshopBrowserJsonSize } from '@/platform/browser-json';

import { loadEditorPageBundle } from '../../../../_lib/authoring-editor-page';

export const metadata: Metadata = { title: '开局预设 · Workshop 编辑器' };

export default async function DraftOpeningPresetsPage({ params, searchParams }: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { draftId } = await params;
  const { preset, ...navigationParams } = await searchParams;
  const selectedPreset = entryIdSchema.safeParse(preset);
  const navigation = decodeEditorNavigationSearchParams(navigationParams);
  const bundle = await loadEditorPageBundle(draftId);
  if (!bundle) notFound();
  if (bundle.authoringMode === 'single_character') {
    redirect(`/workshop/drafts/${encodeURIComponent(draftId)}/basic`);
  }
  const basic = bundle.getBasic();
  const props = assertWorkshopBrowserJsonSize({
    initial: bundle.getOpeningPresets(),
    editable: bundle.editor.permissions.canEdit && !bundle.editor.draft.frozen,
    source: {
      packageId: bundle.editor.package.packageId,
      version: basic.version,
      displayName: basic.displayName,
    },
    selectedPresetId: selectedPreset.success ? selectedPreset.data : null,
    focusPointer: navigation.focusPointer,
  });
  return <OpeningPresetsWorkspace {...props} />;
}
