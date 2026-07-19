import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { VersionSubmissionWorkspace } from '@/modules/authoring/ui';
import { ReviewDiff } from '@/modules/review/ui';

import {
  assertAuthoringBrowserProps,
  loadDraftDiff,
  loadEditorShell,
} from '../../../_lib/authoring-page';

export const metadata: Metadata = { title: '版本与提交 · Workshop 编辑器' };

export default async function DraftReleasePage({ params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  const [editor, draftDiff] = await Promise.all([
    loadEditorShell(draftId),
    loadDraftDiff(draftId),
  ]);
  if (!editor) notFound();
  const props = assertAuthoringBrowserProps({ editor, draftDiff });
  return (
    <VersionSubmissionWorkspace
      editor={props.editor}
      diffContent={props.draftDiff ? (
        <ReviewDiff diff={props.draftDiff.diff} />
      ) : (
        <p className="c-inline-message c-inline-message--warning">
          当前草稿仍有未完成的发行字段或条目；补全后即可生成权威差异，其它校验与编辑操作不受影响。
        </p>
      )}
    />
  );
}
