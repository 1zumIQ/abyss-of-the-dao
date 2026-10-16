import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import { publicPageRoute } from '@/platform/navigation/public-page-route';

import type { Metadata } from 'next';

import { messages } from '@/modules/shell/application-messages';
import { notFound, redirect } from 'next/navigation';

import {
  decodeEditorNavigationSearchParams,
} from '@/modules/authoring/domain/editor-navigation';
import {
  AssetStylesWorkspace,
} from '@/modules/authoring/ui/editor/assets/AssetStylesWorkspace';

import '@/modules/authoring/ui/editor/assets/assets.css';

import { assertWorkshopBrowserJsonSize } from '@/platform/browser-json';
import {
  loadEditorPageBundle,
} from '../../../../../../_lib/authoring-editor-page';

export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return {
    title: translate(messages, locale, 'metadata.imagesAndStyles'),
  };
}

export default async function DraftAssetsPage({ params, searchParams }: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { draftId } = await params;
  const navigation = decodeEditorNavigationSearchParams(await searchParams);
  const bundle = await loadEditorPageBundle(draftId, 'assets', navigation.stylePath ?? undefined);
  if (!bundle) notFound();
  if (bundle.authoringMode === 'single_character') {
    redirect(publicPageRoute(`/workshop/drafts/${encodeURIComponent(draftId)}/basic`));
  }
  const { assets } = bundle;
  const selectedAssetId = navigation.assetId
    && assets.assets.some((asset) => asset.assetId === navigation.assetId)
    ? navigation.assetId
    : null;
  const props = assertWorkshopBrowserJsonSize({
    assets,
    styles: bundle.styleList,
    selectedAssetId,
    assetFocusPointer: navigation.focusPointer,
    selectedStyle: bundle.selectedStyle,
    styleTextPosition: navigation.textPosition,
    editable: bundle.editable,
  });
  return <AssetStylesWorkspace {...props} />;
}
