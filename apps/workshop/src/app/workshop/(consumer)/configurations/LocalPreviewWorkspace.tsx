'use client';

import { useEffect, type ReactNode } from 'react';

import {
  LocalPreviewUnifiedDiff,
} from '@/modules/local-preview/ui/components/LocalPreviewUnifiedDiff';
import {
  WorkshopPreviewFilePicker,
} from '@/modules/local-preview/ui/panel/WorkshopPreviewFilePicker';
import {
  WorkshopPreviewGraphExplorer,
} from '@/modules/local-preview/ui/panel/WorkshopPreviewGraphExplorer';
import {
  WorkshopTavernSnapshotPicker,
} from '@/modules/local-preview/ui/panel/WorkshopTavernSnapshotPicker';
import {
  useEphemeralWorkshopPreviewFile,
  type EphemeralWorkshopPreviewFileSelection,
} from '@/modules/local-preview/ui/panel/useEphemeralWorkshopPreviewFile';
import {
  useWorkshopPreview,
  type WorkshopPreviewContextValue,
} from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import {
  useWorkshopEmbedMode,
  type WorkshopEmbedMode,
} from '@/modules/shell/ui/useWorkshopEmbedMode';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';

import styles from './local-preview-workspace.module.css';

function LocalPreviewPageHeader({
  action,
}: Readonly<{
  action?: ReactNode;
}>) {
  return (
    <header className={`c-page-head ${styles.pageHead}`}>
      <div className={`c-page-head__copy ${styles.pageHeadCopy}`}>
        <div className={styles.pageTitleRow}>
          <h1
            className={`c-page-head__title ${styles.pageTitle}`}
            id="local-preview-page-title"
          >
            本地配置预览
          </h1>
          {action ? <div className={styles.pageTitleAction}>{action}</div> : null}
        </div>
        <p className="c-page-head__description">
          选择角色卡，查看已安装内容和可以进行的调整。
        </p>
      </div>
    </header>
  );
}

/**
 * The Tavern iframe ("embed") flows snapshot capture through the bridge,
 * while the independent Workshop deployment must accept a local JSON file.
 *
 * Both pickers target the same shared Worker session, so showing both is
 * redundant — and inside a Tavern iframe the manual JSON file picker is a
 * dead path because the user already has the role loaded by Tavern. Render
 * the one path that actually works for the deployment surface.
 */
export function LocalPreviewWorkspaceCardPicker({
  mode,
  preview,
  selection,
}: Readonly<{
  mode: WorkshopEmbedMode;
  preview: WorkshopPreviewContextValue;
  selection: EphemeralWorkshopPreviewFileSelection;
}>) {
  if (mode === 'embed') return null;
  return (
    <WorkshopPreviewFilePicker
      compact
      preview={preview}
      selection={selection}
    />
  );
}

function LocalPreviewWorkspaceLayout({
  headerAction,
  preview,
  selection,
  setup,
}: Readonly<{
  headerAction?: ReactNode;
  preview: WorkshopPreviewContextValue;
  selection: EphemeralWorkshopPreviewFileSelection;
  setup?: ReactNode;
}>) {
  return (
    <>
      <LocalPreviewPageHeader action={headerAction} />
      <section
        aria-labelledby="local-preview-page-title"
        className={styles.workspace}
      >
        {setup ? <div className={styles.setupBar}>{setup}</div> : null}
        <div className={styles.projections}>
          {preview.error ? (
            <WorkshopNotice role="alert" tone="warning">
              {preview.error.message}
            </WorkshopNotice>
          ) : null}
          <WorkshopPreviewGraphExplorer busy={selection.importing} preview={preview} />
          <LocalPreviewUnifiedDiff diff={preview.state.projection.diff} />
        </div>
      </section>
    </>
  );
}

export function LocalPreviewWorkspaceView({
  preview,
}: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const selection = useEphemeralWorkshopPreviewFile(preview.actions);
  const embedMode = useWorkshopEmbedMode();

  useEffect(() => {
    void preview.actions.start();
  }, [preview.actions]);

  if (embedMode === 'embed') {
    return (
      <WorkshopTavernSnapshotPicker preview={preview}>
        {({ action, details }) => (
          <LocalPreviewWorkspaceLayout
            headerAction={action}
            preview={preview}
            selection={selection}
            setup={details}
          />
        )}
      </WorkshopTavernSnapshotPicker>
    );
  }

  return (
    <LocalPreviewWorkspaceLayout
      preview={preview}
      selection={selection}
      setup={(
        <LocalPreviewWorkspaceCardPicker
          mode={embedMode}
          preview={preview}
          selection={selection}
        />
      )}
    />
  );
}

export function LocalPreviewWorkspace() {
  return <LocalPreviewWorkspaceView preview={useWorkshopPreview()} />;
}
