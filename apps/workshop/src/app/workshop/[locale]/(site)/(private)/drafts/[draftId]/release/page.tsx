import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';
import { notFound } from 'next/navigation';

import {
  VersionSubmissionWorkspace,
} from '@daoyuan/editor/authoring/ui/editor/release/VersionSubmissionWorkspace';

import '@daoyuan/editor/authoring/ui/editor/release/release.css';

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
      title: translate(messages, locale, 'metadata.versionsAndSubmission'),
    };
  }));
}

export default function DraftReleasePage({ params }: { params: Promise<{ draftId: string; locale: string }> }) {
  return runPromise(Effect.gen(function* () {
    const route = yield* portStep(() => params);
    const bundle = yield* portStep(() => loadEditorPageBundle(route, 'shell'));
    if (!bundle) notFound();
    const { editor } = bundle;
    const props = assertWorkshopBrowserJsonSize({ editor });
    return <VersionSubmissionWorkspace editor={props.editor} />;
  }));
}
