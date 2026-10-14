import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import {
  VersionSubmissionWorkspace,
} from '@/modules/authoring/ui/editor/release/VersionSubmissionWorkspace';

import '@/modules/authoring/ui/editor/release/release.css';

import { assertWorkshopBrowserJsonSize } from '@/platform/browser-json';
import {
  loadEditorPageBundle,
} from '../../../../_lib/authoring-editor-page';

export const metadata: Metadata = { title: "Versions and submission · Workshop editor" };

export default async function DraftReleasePage({ params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  const bundle = await loadEditorPageBundle(draftId, 'shell');
  if (!bundle) notFound();
  const { editor } = bundle;
  const props = assertWorkshopBrowserJsonSize({ editor });
  return <VersionSubmissionWorkspace editor={props.editor} />;
}
