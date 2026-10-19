import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import { publicPageRoute } from '@/platform/navigation/public-page-route';

import type { Metadata } from 'next';

import { messages } from '@/modules/shell/application-messages';
import { notFound, redirect } from 'next/navigation';

import { decodeEditorNavigationSearchParams } from '@/modules/authoring/domain/editor-navigation';
import { OpeningPresetsWorkspace } from '@/modules/authoring/ui/editor/opening-presets/OpeningPresetsWorkspace';
import { entryIdSchema } from '@/modules/content/domain/primitives';
import { assertWorkshopBrowserJsonSize } from '@/platform/browser-json';

import { loadEditorPageBundle } from '../../../../../../_lib/authoring-editor-page';

export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return {
    title: translate(messages, locale, 'metadata.openingPresets'),
  };
}

export default async function DraftOpeningPresetsPage({ params, searchParams }: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { draftId } = await params;
  const { preset, ...navigationParams } = await searchParams;
  const selectedPreset = entryIdSchema.safeParse(preset);
  const navigation = decodeEditorNavigationSearchParams(navigationParams);
  const bundle = await loadEditorPageBundle(draftId, 'opening-presets');
  if (!bundle) notFound();
  if (bundle.authoringMode === 'single_character') {
    redirect(publicPageRoute(`/workshop/drafts/${encodeURIComponent(draftId)}/basic`));
  }
  const basic = bundle.basic;
  const props = assertWorkshopBrowserJsonSize({
    initial: bundle.openingPresets,
    editable: bundle.editable,
    source: {
      packageId: bundle.packageId,
      version: basic.version,
      displayName: basic.displayName,
    },
    selectedPresetId: selectedPreset.success ? selectedPreset.data : null,
    focusPointer: navigation.focusPointer,
  });
  return <OpeningPresetsWorkspace {...props} />;
}
