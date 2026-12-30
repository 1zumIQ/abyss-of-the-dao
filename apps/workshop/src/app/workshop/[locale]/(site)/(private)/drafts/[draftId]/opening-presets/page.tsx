import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';

import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';
import { notFound } from 'next/navigation';

import { decodeEditorNavigationSearchParams } from '@daoyuan/editor/authoring/domain';
import { OpeningPresetsWorkspace } from '@daoyuan/editor/authoring/ui/editor/opening-presets/OpeningPresetsWorkspace';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { assertWorkshopBrowserJsonSize } from '@daoyuan/workshop-client/server/browser-json';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { loadEditorPageBundle } from '../../../../../../_lib/authoring-editor-page';

export function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale) ?? DEFAULT_LOCALE;
    return {
      title: translate(messages, locale, 'metadata.openingPresets'),
    };
  }));
}

export default function DraftOpeningPresetsPage({ params, searchParams }: {
  params: Promise<{ draftId: string; locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return runPromise(Effect.gen(function* () {
    const route = yield* portStep(() => params);
    const { preset, ...navigationParams } = yield* portStep(() => searchParams);
    const selectedPreset = entryIdSchema.safeParse(preset);
    const navigation = decodeEditorNavigationSearchParams(navigationParams);
    const bundle = yield* portStep(() => loadEditorPageBundle(route, 'opening-presets'));
    if (!bundle) notFound();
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
  }));
}
