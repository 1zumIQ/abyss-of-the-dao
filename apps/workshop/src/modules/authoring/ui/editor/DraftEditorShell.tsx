import { Badge } from '@daoyuan/ui/badge';
import type { ReactNode } from 'react';

import type {
  WorkshopAuthoringEditorReadModelV1,
  WorkshopAuthoringValidationFindingsPageV1,
} from '@/modules/authoring/domain';

import { DraftEditorProvider } from '../state';
import { AutosaveStatus } from './AutosaveStatus';
import { AuthoringIssuesProvider } from './AuthoringIssues';
import { EditorSectionNav } from './EditorSectionNav';

const STATUS_COPY: Readonly<Record<WorkshopAuthoringEditorReadModelV1['workflowStatus'], string>> = {
  draft: '草稿',
  submitted: '已提交',
  awaiting_review: '等待审核',
  rejected: '已驳回',
  approved: '已批准',
  publishing: '正在发布',
  publish_failed: '发布故障',
  published: '已发布',
};

export interface DraftEditorShellProps {
  editor: WorkshopAuthoringEditorReadModelV1;
  initialFindings: WorkshopAuthoringValidationFindingsPageV1 | null;
  children: ReactNode;
}

export function DraftEditorShell({ children, editor, initialFindings }: DraftEditorShellProps) {
  return (
    <DraftEditorProvider draftId={editor.draft.draftId} revision={editor.draft.revision}>
      <AuthoringIssuesProvider
        key={[
          editor.validation?.validationRunId ?? 'no-validation',
          editor.validation?.status ?? 'none',
          editor.validation?.revision ?? editor.draft.revision,
          editor.validation?.isStale ? 'stale' : 'current',
          editor.validation?.staleReasons.join(',') ?? '',
        ].join(':')}
        editor={editor}
        initialFindings={initialFindings}
      >
        <div className="l-draft-editor">
        <header className="c-editor-heading">
          <div className="c-editor-heading__identity">
            <div className="c-editor-heading__badges">
              <Badge variant={editor.package.packageType === 'dlc' ? 'default' : 'secondary'}>
                {editor.package.packageType === 'dlc' ? '官方 DLC' : '社区 MOD'}
              </Badge>
              <Badge variant="outline">{STATUS_COPY[editor.workflowStatus]}</Badge>
              {editor.draft.frozen ? <Badge variant="destructive">只读快照</Badge> : null}
            </div>
            <p>作者草稿</p>
            <h1>{editor.package.packageId}</h1>
          </div>
          <AutosaveStatus />
        </header>
        {!editor.permissions.canEdit || editor.draft.frozen ? (
          <div className="c-editor-notice" role="note">
            当前工作流不允许修改这份草稿；你仍可以查看内容与状态。
          </div>
        ) : null}
        <EditorSectionNav draftId={editor.draft.draftId} />
        <main className="c-editor-section">{children}</main>
        </div>
      </AuthoringIssuesProvider>
    </DraftEditorProvider>
  );
}
