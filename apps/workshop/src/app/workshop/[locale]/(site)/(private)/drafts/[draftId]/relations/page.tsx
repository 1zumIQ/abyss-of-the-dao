import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';

import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';
import { notFound } from 'next/navigation';

import { decodeEditorNavigationSearchParams } from '@daoyuan/editor/authoring/domain';
import {
  RelationsEditor,
} from '@daoyuan/editor/authoring/ui/editor/relations/RelationsEditor';

import '@daoyuan/editor/authoring/ui/editor/relations/relations.css';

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
      title: translate(messages, locale, 'metadata.dependenciesAndConflicts'),
    };
  }));
}

export default function DraftRelationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ draftId: string; locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return runPromise(Effect.gen(function* () {
    const [route, navigation] = yield* Effect.all([
      portStep(() => params),
      Effect.map(portStep(() => searchParams), decodeEditorNavigationSearchParams),
    ], { concurrency: 'unbounded' });
    const bundle = yield* portStep(() => loadEditorPageBundle(route, 'relations'));
    if (!bundle) notFound();
    const props = assertWorkshopBrowserJsonSize({
      initial: bundle.relations,
      editable: bundle.editable,
      packageId: bundle.packageId,
      focusPointer: navigation.focusPointer,
      focusRelation: navigation.relation && navigation.relationTargetId
        ? { kind: navigation.relation, targetId: navigation.relationTargetId }
        : null,
    });
    return <RelationsEditor {...props} />;
  }));
}
