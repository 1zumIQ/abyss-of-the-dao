import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import {
  decodeEditorNavigationSearchParams,
} from '@/modules/authoring/domain/editor-navigation';
import type {
  WorkshopAuthoringStyleListV1,
} from '@/modules/authoring/domain/editor-read-model';
import {
  AssetStylesWorkspace,
} from '@/modules/authoring/ui/editor/assets/AssetStylesWorkspace';

import '@/modules/authoring/ui/editor/assets/assets.css';

import { assertWorkshopBrowserJsonSize } from '@/platform/browser-json';
import {
  loadEditorPageBundle,
} from '../../../../_lib/authoring-editor-page';

export const metadata: Metadata = { title: '图片与样式 · Workshop 编辑器' };

export default async function DraftAssetsPage({ params, searchParams }: {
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
  const { assets } = bundle;
  const styles = bundle.getStyleList();
  const requestedStyle = navigation.stylePath;
  const selectedPath = requestedStyle
    ? styles.styles.some((style: WorkshopAuthoringStyleListV1['styles'][number]) => style.path === requestedStyle)
      ? requestedStyle
      : null
    : styles.styles[0]?.path ?? null;
  const selectedStyle = selectedPath ? bundle.getStyle(selectedPath) : null;
  const selectedAssetId = navigation.assetId
    && assets.assets.some((asset) => asset.assetId === navigation.assetId)
    ? navigation.assetId
    : null;
  const props = assertWorkshopBrowserJsonSize({
    assets,
    styles,
    selectedAssetId,
    assetFocusPointer: navigation.focusPointer,
    selectedStyle,
    styleTextPosition: navigation.textPosition,
    editable: bundle.editor.permissions.canEdit && !bundle.editor.draft.frozen,
  });
  return <AssetStylesWorkspace {...props} />;
}
