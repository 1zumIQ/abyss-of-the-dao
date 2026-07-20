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
        <p className="c-ed-note c-ed-note--warning">
          草稿还没有补全发行信息与内容条目，暂时无法生成版本差异；补全后即可查看，其它校验与编辑操作不受影响。
        </p>
      )}
    />
  );
}
