import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';

import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';
import { notFound } from 'next/navigation';

import { decodeEditorNavigationSearchParams } from '@daoyuan/editor/authoring/domain';
import {
  AssetStylesWorkspace,
} from '@daoyuan/editor/authoring/ui/editor/assets/AssetStylesWorkspace';

import '@daoyuan/editor/authoring/ui/editor/assets/assets.css';

import { assertWorkshopBrowserJsonSize } from '@daoyuan/workshop-client/server/browser-json';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import {
  loadEditorPageBundle,
} from '../../../../../../_lib/authoring-editor-page';

export function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale) ?? DEFAULT_LOCALE;
    return {
      title: translate(messages, locale, 'metadata.imagesAndStyles'),
    };
  }));
}

export default function DraftAssetsPage({ params, searchParams }: {
  params: Promise<{ draftId: string; locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return runPromise(Effect.gen(function* () {
    const route = yield* portStep(() => params);
    const navigation = decodeEditorNavigationSearchParams((yield* portStep(() => searchParams)));
    const bundle = yield* portStep(() => loadEditorPageBundle(route, 'assets', navigation.stylePath ?? undefined));
    if (!bundle) notFound();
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
  }));
}
