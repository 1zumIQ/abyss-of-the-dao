import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import { publicPageRoute } from '@/platform/navigation/public-page-route';

import type { Metadata } from 'next';

import { messages } from '@/modules/shell/application-messages';
import { notFound, redirect } from 'next/navigation';

import {
  decodeEditorNavigationSearchParams,
} from '@/modules/authoring/domain/editor-navigation';
import {
  ReadmeEditor,
} from '@/modules/authoring/ui/editor/readme/ReadmeEditor';

import '@/modules/authoring/ui/editor/readme/readme.css';

import { assertWorkshopBrowserJsonSize } from '@/platform/browser-json';
import {
  loadEditorPageBundle,
} from '../../../../../../_lib/authoring-editor-page';

export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return {
    title: translate(messages, locale, 'metadata.readme'),
  };
}

export default async function DraftReadmePage({ params, searchParams }: {
  params: Promise<{ draftId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { draftId } = await params;
  const navigation = decodeEditorNavigationSearchParams(await searchParams);
  const bundle = await loadEditorPageBundle(draftId, 'readme');
  if (!bundle) notFound();
  if (bundle.authoringMode === 'single_character') {
    redirect(publicPageRoute(`/workshop/drafts/${encodeURIComponent(draftId)}/basic`));
  }
  const props = assertWorkshopBrowserJsonSize({
    initial: bundle.readme,
    assets: bundle.assets.assets,
    editable: bundle.editable,
    textPosition: navigation.textPosition,
  });
  return <ReadmeEditor {...props} />;
}
