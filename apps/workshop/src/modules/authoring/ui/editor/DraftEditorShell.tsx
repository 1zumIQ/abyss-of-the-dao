'use client';

import { WorkshopHeaderLeading } from '@/modules/shell/ui/WorkshopHeaderActions';
import { Badge } from '@daoyuan/ui/badge';
import { MobileShellTopBarActions } from '@daoyuan/ui/mobile-shell';
import type { ReactNode } from 'react';

import type {
  WorkshopAuthoringEditorReadModelV1,
} from '@/modules/authoring/domain';

import { CHARACTER_EDITOR_SECTION_GROUPS, EDITOR_SECTION_GROUPS } from '../routes';
import { DraftEditorProvider, useDraftEditorLifecycle } from '../state';
import { AuthoringIssuesProvider } from './AuthoringIssues';
import { AuthoringIssuesDrawer } from './AuthoringIssuesDrawer';
import { AutosaveStatus } from './AutosaveStatus';
import { CopyPackageId } from './CopyPackageId';
import { DraftEditorMobileChrome } from './DraftEditorMobileChrome';
import { EditorBackLink } from './EditorBackLink';
import { EditorSectionNav } from './EditorSectionNav';
import { EditorSectionSelect } from './EditorSectionSelect';

const STATUS_COPY: Readonly<Record<WorkshopAuthoringEditorReadModelV1['stage'], string>> = {
  draft: '草稿',
  awaiting_review: '等待审核',
  rejected: '已驳回',
  approved: '已批准',
  publishing: '正在发布',
  publish_failed: '发布故障',
  published: '已发布',
};

export interface DraftEditorShellProps {
  editor: WorkshopAuthoringEditorReadModelV1;
  children: ReactNode;
  authoringMode?: 'full' | 'single_character';
}

export function DraftEditorShell({ children, editor, authoringMode = 'full' }: DraftEditorShellProps) {
  return (
    <DraftEditorProvider
      draftId={editor.draft.draftId}
      editor={editor}
      revision={editor.draft.revision}
    >
      <DraftEditorShellContent authoringMode={authoringMode}>{children}</DraftEditorShellContent>
    </DraftEditorProvider>
  );
}

function DraftEditorShellContent({ children, authoringMode }: Readonly<{ children: ReactNode; authoringMode: 'full' | 'single_character' }>) {
  const groups = authoringMode === 'single_character' ? CHARACTER_EDITOR_SECTION_GROUPS : EDITOR_SECTION_GROUPS;
  const { editor } = useDraftEditorLifecycle();
  const readOnly = !editor.permissions.canEdit || editor.draft.frozen;
  const title = editor.draft.displayName;
  return (
    <AuthoringIssuesProvider editor={editor}>
      <DraftEditorMobileChrome
        groups={groups}
        draftId={editor.draft.draftId}
        title={title}
      />
      <MobileShellTopBarActions>
        <div className="c-ed-mobile-chrome__save">
          <AutosaveStatus compact />
        </div>
        <AuthoringIssuesDrawer
          draftId={editor.draft.draftId}
          appearance="mobile-shell"
        />
      </MobileShellTopBarActions>
      <div className="c-ed-shell l-container">
        <aside className="c-ed-side">
          <div className="c-ed-topbar">
            <EditorBackLink appearance="ghost" className="c-ed-topbar__back" />
            <EditorSectionSelect groups={groups} draftId={editor.draft.draftId} />
            <AuthoringIssuesDrawer
              draftId={editor.draft.draftId}
              appearance="compact"
            />
            <AutosaveStatus compact />
          </div>
          <div className="c-ed-side__body">
            <WorkshopHeaderLeading><EditorBackLink className="c-ed-back" /></WorkshopHeaderLeading>
            <header className="c-ed-heading">
              <div className="c-ed-heading__line">
                <h1 className="c-ed-heading__title">{title}</h1>
                <div className="c-ed-heading__badges">
                  <Badge variant={editor.package.packageType === 'dlc' ? 'default' : 'secondary'}>
                    {editor.package.packageType === 'dlc' ? '官方 DLC' : '社区 MOD'}
                  </Badge>
                  <Badge variant="outline">{STATUS_COPY[editor.stage]}</Badge>
                  {editor.draft.frozen ? <Badge variant="destructive">只读版本</Badge> : null}
                </div>
              </div>
              <CopyPackageId packageId={editor.package.packageId} />
            </header>
            {readOnly ? (
              <p className="c-ed-note" role="note">
                当前状态不允许修改这份草稿；你仍可以查看内容与状态。
              </p>
            ) : null}
            <EditorSectionNav groups={groups} draftId={editor.draft.draftId} />
            <footer className="c-ed-side__footer">
              <AutosaveStatus />
              <AuthoringIssuesDrawer draftId={editor.draft.draftId} />
            </footer>
          </div>
        </aside>
        <section className="c-ed-content" aria-label="草稿编辑内容">
          {children}
        </section>
      </div>
    </AuthoringIssuesProvider>
  );
}
