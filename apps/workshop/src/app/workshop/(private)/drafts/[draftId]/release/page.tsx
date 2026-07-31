import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import {
  VersionSubmissionWorkspace,
} from '@/modules/authoring/ui/editor/release/VersionSubmissionWorkspace';

import '@/modules/authoring/ui/editor/release/release.css';

import {
  assertAuthoringBrowserProps,
  loadEditorPageBundle,
} from '../../../../_lib/authoring-page';

export const metadata: Metadata = { title: '版本与提交 · Workshop 编辑器' };

export default async function DraftReleasePage({ params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  const bundle = await loadEditorPageBundle(draftId);
  if (!bundle) notFound();
  const { editor } = bundle;
  const props = assertAuthoringBrowserProps({ editor });
  return <VersionSubmissionWorkspace editor={props.editor} />;
}
