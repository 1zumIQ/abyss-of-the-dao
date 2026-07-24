import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { VersionSubmissionWorkspace } from '@/modules/authoring/ui';

import {
  assertAuthoringBrowserProps,
  loadEditorShell,
} from '../../../../_lib/authoring-page';

export const metadata: Metadata = { title: '版本与提交 · Workshop 编辑器' };

export default async function DraftReleasePage({ params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  const editor = await loadEditorShell(draftId);
  if (!editor) notFound();
  const props = assertAuthoringBrowserProps({ editor });
  return <VersionSubmissionWorkspace editor={props.editor} />;
}
