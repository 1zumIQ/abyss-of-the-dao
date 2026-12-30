import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';

import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';
import { notFound } from 'next/navigation';

import { decodeEditorNavigationSearchParams } from '@daoyuan/editor/authoring/domain';
import {
  ReadmeEditor,
} from '@daoyuan/editor/authoring/ui/editor/readme/ReadmeEditor';

import '@daoyuan/editor/authoring/ui/editor/readme/readme.css';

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
      title: translate(messages, locale, 'metadata.readme'),
    };
  }));
}

export default function DraftReadmePage({ params, searchParams }: {
  params: Promise<{ draftId: string; locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return runPromise(Effect.gen(function* () {
    const route = yield* portStep(() => params);
    const navigation = decodeEditorNavigationSearchParams((yield* portStep(() => searchParams)));
    const bundle = yield* portStep(() => loadEditorPageBundle(route, 'readme'));
    if (!bundle) notFound();
    const props = assertWorkshopBrowserJsonSize({
      initial: bundle.readme,
      assets: bundle.assets.assets,
      editable: bundle.editable,
      textPosition: navigation.textPosition,
    });
    return <ReadmeEditor {...props} />;
  }));
}
