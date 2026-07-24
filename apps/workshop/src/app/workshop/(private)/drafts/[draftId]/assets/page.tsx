import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { AssetStylesWorkspace } from '@/modules/authoring/ui';
import {
  decodeEditorNavigationSearchParams,
  type WorkshopAuthoringStyleListV1,
} from '@/modules/authoring/domain';

import {
  assertAuthoringBrowserProps,
  loadEditorAssets,
  loadEditorShell,
  loadStyle,
  loadStyleList,
} from '../../../../_lib/authoring-page';

export const metadata: Metadata = { title: '图片与样式 · Workshop 编辑器' };

export default async function DraftAssetsPage({ params, searchParams }: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { draftId } = await params;
  const navigation = decodeEditorNavigationSearchParams(await searchParams);
  const [assets, styles, editor] = await Promise.all([
    loadEditorAssets(draftId),
    loadStyleList(draftId),
    loadEditorShell(draftId),
  ]);
  if (!assets || !styles || !editor) notFound();
  const requestedStyle = navigation.stylePath;
  const selectedPath = requestedStyle
    ? styles.styles.some((style: WorkshopAuthoringStyleListV1['styles'][number]) => style.path === requestedStyle)
      ? requestedStyle
      : null
    : styles.styles[0]?.path ?? null;
  const selectedStyle = selectedPath ? await loadStyle(draftId, selectedPath) : null;
  const selectedAssetId = navigation.assetId
    && assets.assets.some((asset) => asset.assetId === navigation.assetId)
    ? navigation.assetId
    : null;
  const props = assertAuthoringBrowserProps({
    assets,
    styles,
    selectedAssetId,
    assetFocusPointer: navigation.focusPointer,
    selectedStyle,
    styleTextPosition: navigation.textPosition,
    editable: editor.permissions.canEdit && !editor.draft.frozen,
  });
  return <AssetStylesWorkspace {...props} />;
}
