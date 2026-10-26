import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';
import { notFound } from 'next/navigation';

import {
  VersionSubmissionWorkspace,
} from '@daoyuan/editor/authoring/ui/editor/release/VersionSubmissionWorkspace';

import '@daoyuan/editor/authoring/ui/editor/release/release.css';

import { assertWorkshopBrowserJsonSize } from '@daoyuan/workshop-client/server/browser-json';
import {
  loadEditorPageBundle,
} from '../../../../../../_lib/authoring-editor-page';

export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return {
    title: translate(messages, locale, 'metadata.versionsAndSubmission'),
  };
}

export default async function DraftReleasePage({ params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  const bundle = await loadEditorPageBundle(draftId, 'shell');
  if (!bundle) notFound();
  const { editor } = bundle;
  const props = assertWorkshopBrowserJsonSize({ editor });
  return <VersionSubmissionWorkspace editor={props.editor} />;
}
