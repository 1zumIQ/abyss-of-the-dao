import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import { publicPageRoute } from '@/platform/navigation/public-page-route';

import type { Metadata } from 'next';

import { messages } from '@/modules/shell/application-messages';
import { notFound, redirect } from 'next/navigation';

import {
  decodeEditorNavigationSearchParams,
} from '@/modules/authoring/domain/editor-navigation';
import {
  RelationsEditor,
} from '@/modules/authoring/ui/editor/relations/RelationsEditor';

import '@/modules/authoring/ui/editor/relations/relations.css';

import { assertWorkshopBrowserJsonSize } from '@/platform/browser-json';
import {
  loadEditorPageBundle,
} from '../../../../../../_lib/authoring-editor-page';

export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return {
    title: translate(messages, locale, 'metadata.dependenciesAndConflicts'),
  };
}

export default async function DraftRelationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ draftId }, navigation] = await Promise.all([
    params,
    searchParams.then(decodeEditorNavigationSearchParams),
  ]);
  const bundle = await loadEditorPageBundle(draftId, 'relations');
  if (!bundle) notFound();
  if (bundle.authoringMode === 'single_character') {
    redirect(publicPageRoute(`/workshop/drafts/${encodeURIComponent(draftId)}/basic`));
  }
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
}
