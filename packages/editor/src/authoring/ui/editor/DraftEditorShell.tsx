'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { HeaderLeading } from '@daoyuan/workshop-client/shell/HeaderActions';
import { Badge } from '@daoyuan/ui/badge';
import { TooltipProvider } from '@daoyuan/ui/tooltip';
import { packageTypeBadgeVariant, workflowStageBadgeVariant } from '@daoyuan/workshop-client/static-ui';
import { MobileShellTopBarTool } from '@daoyuan/ui/mobile-shell';
import type { ReactNode } from 'react';

import type {
  WorkshopAuthoringEditorReadModelV1,
  WorkshopAuthoringMode,
} from '@daoyuan/editor/authoring/domain';

import { getEditorSectionGroups } from '../routes';
import { DraftEditorProvider, useDraftEditorLifecycle } from '../state';
import { AuthoringIssuesProvider } from './AuthoringIssues';
import { AuthoringIssuesDrawer } from './AuthoringIssuesDrawer';
import { AutosaveStatus } from './AutosaveStatus';
import { CopyPackageId } from './CopyPackageId';
import { DraftEditorMobileChrome } from './DraftEditorMobileChrome';
import { EditorBackLink } from './EditorBackLink';
import { EditorSectionNav } from './EditorSectionNav';
import { EditorSectionSelect } from './EditorSectionSelect';



export interface DraftEditorShellProps {
  editor: WorkshopAuthoringEditorReadModelV1;
  children: ReactNode;
  authoringMode?: WorkshopAuthoringMode;
  canManageRelations?: boolean;
  /** Environment availability of script entrypoints, resolved by Workshop. */
  scriptEditingEnabled?: boolean;
}

export function DraftEditorShell({
  children,
  editor,
  authoringMode = 'full',
  canManageRelations = false,
  scriptEditingEnabled = false,
}: DraftEditorShellProps) {
  return (
    <DraftEditorProvider
      draftId={editor.draft.draftId}
      editor={editor}
      revision={editor.draft.revision}
      scriptEditingEnabled={scriptEditingEnabled}
    >
      <DraftEditorShellContent authoringMode={authoringMode} canManageRelations={canManageRelations}>{children}</DraftEditorShellContent>
    </DraftEditorProvider>
  );
}

function DraftEditorShellContent({ children, authoringMode, canManageRelations }: Readonly<{ children: ReactNode; authoringMode: WorkshopAuthoringMode; canManageRelations: boolean }>) {
  const translateCopy = useTranslations(messages);
  const STATUS_COPY: Readonly<Record<WorkshopAuthoringEditorReadModelV1['stage'], string>> = {
  draft: translateCopy("statusCopy.draft"),
  awaiting_review: translateCopy("statusCopy.awaitingReview"),
  rejected: translateCopy("statusCopy.rejected"),
  approved: translateCopy("statusCopy.approved"),
  publishing: translateCopy("statusCopy.publishing"),
  publish_failed: translateCopy("statusCopy.publicationFailure"),
  published: translateCopy("statusCopy.published"),
};
  const { locale } = useLocale();
  const groups = getEditorSectionGroups(locale, authoringMode, canManageRelations);
  const { editor } = useDraftEditorLifecycle();
  const readOnly = !editor.permissions.canEdit || editor.draft.frozen;
  const title = editor.draft.displayName;
  return (
    <AuthoringIssuesProvider editor={editor}>
      <TooltipProvider delayDuration={400}>
        <DraftEditorMobileChrome
          groups={groups}
          draftId={editor.draft.draftId}
          title={title}
        />
        <AutosaveStatus mobileShell />
        <MobileShellTopBarTool>
          <AuthoringIssuesDrawer
            draftId={editor.draft.draftId}
            appearance="mobile-shell"
          />
        </MobileShellTopBarTool>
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
              <HeaderLeading><EditorBackLink className="c-back-button" /></HeaderLeading>
              <header className="c-ed-heading">
                <div className="c-ed-heading__line">
                  <h1 className="c-ed-heading__title">{title}</h1>
                  <div className="c-ed-heading__badges">
                    <Badge variant={packageTypeBadgeVariant(editor.package.packageType)}>
                      {editor.package.packageType === 'dlc' ? translateCopy("drafteditorshellcontent.officialDlc") : translateCopy("drafteditorshellcontent.communityMod")}
                    </Badge>
                    <Badge variant={workflowStageBadgeVariant(editor.stage)}>{STATUS_COPY[editor.stage]}</Badge>
                    {editor.draft.frozen ? <Badge variant="destructive">{translateCopy("drafteditorshellcontent.readOnlyVersion")}</Badge> : null}
                  </div>
                </div>
                <CopyPackageId packageId={editor.package.packageId} />
              </header>
              {readOnly ? (
                <p className="c-workshop-notice" role="note">
                  {translateCopy("drafteditorshellcontent.theCurrentStatusDoesNotAllowEditsToThis")}</p>
              ) : null}
              <EditorSectionNav groups={groups} draftId={editor.draft.draftId} />
              <footer className="c-ed-side__footer">
                <div className="c-ed-save-slot"><AutosaveStatus /></div>
                <AuthoringIssuesDrawer draftId={editor.draft.draftId} />
              </footer>
            </div>
          </aside>
          <section className="c-ed-content" aria-label={translateCopy("drafteditorshellcontent.draftEditorContent")}>
            {children}
          </section>
        </div>
      </TooltipProvider>
    </AuthoringIssuesProvider>
  );
}
