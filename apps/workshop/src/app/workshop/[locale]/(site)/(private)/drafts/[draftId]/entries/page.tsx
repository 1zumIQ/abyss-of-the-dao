import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';

import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';
import { notFound } from 'next/navigation';

import { decodeEditorNavigationSearchParams } from '@daoyuan/editor/authoring/domain';
import {
  EntryWorkspace,
} from '@daoyuan/editor/authoring/ui/editor/entries/EntryWorkspace';

import '@daoyuan/editor/authoring/ui/editor/entries/entries.css';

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
      title: translate(messages, locale, 'metadata.contentEntries'),
    };
  }));
}

export default function DraftEntriesPage({ params, searchParams }: {
  params: Promise<{ draftId: string; locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return runPromise(Effect.gen(function* () {
    const route = yield* portStep(() => params);
    const search = yield* portStep(() => searchParams);
    const navigation = decodeEditorNavigationSearchParams(search);
    // Entry validation links keep their selection when the draft edits entries elsewhere.
    const bundle = yield* portStep(() => loadEditorPageBundle(route, 'entries', navigation.entryId ?? undefined, search));
    if (!bundle) notFound();
    const props = assertWorkshopBrowserJsonSize({
      initialList: bundle.entryList,
      initialEntry: bundle.selectedEntry,
      assets: bundle.assets,
      editable: bundle.editable,
      navigation,
    });
    return <EntryWorkspace {...props} />;
  }));
}
