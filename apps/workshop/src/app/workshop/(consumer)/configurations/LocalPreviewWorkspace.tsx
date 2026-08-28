'use client';

import { useEffect, useState, type ReactNode } from 'react';

import { MobileShellChrome } from '@daoyuan/ui/mobile-shell';
import {
  LocalPreviewSelectedNodeInspector,
} from '@/modules/local-preview/ui/components/LocalPreviewSelectedNodeInspector';
import {
  WorkshopPreviewActions,
  WorkshopPreviewFilePicker,
  WorkshopPreviewGraphSurface,
  WorkshopTavernSnapshotPicker,
  useRepairFeedback,
  workshopPreviewHeaderStats,
} from '@/modules/local-preview/ui/panel';
import {
  useEphemeralWorkshopPreviewFile,
  type EphemeralWorkshopPreviewFileSelection,
} from '@/modules/local-preview/ui/panel/useEphemeralWorkshopPreviewFile';
import {
  useWorkshopPreview,
  type WorkshopPreviewContextValue,
} from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import {
  WorkshopPreviewFailureNotices,
} from '@/modules/local-preview/ui/session';
import {
  useWorkshopEmbedMode,
} from '@/modules/shell/ui/useWorkshopEmbedMode';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

import { LocalPreviewInspectionDrawer } from './LocalPreviewInspectionDrawer';
import styles from './local-preview-workspace.module.css';

function LocalPreviewPageHeader({
  action,
}: Readonly<{
  action?: ReactNode;
}>) {
  return (
    <header
      className={`c-page-head c-page-head--mobile-hidden ${styles.pageHead}`}
    >
      <div className={`c-page-head__copy ${styles.pageHeadCopy}`}>
        <div className={styles.pageHeading}>
          <h1
            className={`c-page-head__title ${styles.pageTitle}`}
            id="local-preview-page-title"
          >
            配置
          </h1>
          <WorkshopHelpHint label="配置">
            选择角色卡，查看已安装内容和可以进行的调整。
          </WorkshopHelpHint>
        </div>
      </div>
      {action ? (
        <div className={`c-page-head__actions ${styles.pageActions}`}>
          {action}
        </div>
      ) : null}
    </header>
  );
}

/**
 * Both deployment surfaces share the capture/file action and setup status
 * slots. Tavern can additionally supply a trailing primary preview action,
 * keeping its apply flow beside the other page-level preview controls.
 */
function LocalPreviewWorkspaceLayout({
  headerAction,
  mobileAction,
  preview,
  previewAction,
  selection,
  setup,
}: Readonly<{
  headerAction?: ReactNode;
  mobileAction?: ReactNode;
  preview: WorkshopPreviewContextValue;
  previewAction?: ReactNode;
  selection: EphemeralWorkshopPreviewFileSelection;
  setup?: ReactNode;
}>) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const busy = selection.importing;
  const repairFeedback = useRepairFeedback();
  const { projection } = preview.state;
  const hasSetupContent = setup !== null && setup !== undefined;
  const hasFailure = preview.registry.status === 'unavailable'
    || preview.actionError !== null;
  const setupBarContent = repairFeedback.message === null ? setup : (
    <p className={styles.setupBarMessage} role="status">
      {repairFeedback.message}
    </p>
  );

  return (
    <div className={styles.viewport}>
      <MobileShellChrome
        leadingActions={mobileAction}
        title="配置"
      />
      <LocalPreviewPageHeader
        action={(
          <>
            {headerAction}
            <WorkshopPreviewActions
              bare
              busy={busy}
              onRepairFeedback={repairFeedback.report}
              preview={preview}
            />
            {previewAction}
          </>
        )}
      />
      <section
        aria-labelledby="local-preview-page-title"
        className={styles.workspace}
      >
        {hasSetupContent || repairFeedback.message !== null ? (
          <div className={styles.setupBar}>
            {/* 状态行时分复用:自动处理反馈短暂替换 picker 的 detail/filestrip,
                反馈消失后原内容恢复,不叠加也不延伸文档流。 */}
            {setupBarContent}
          </div>
        ) : null}
        {hasFailure ? (
          <div className={styles.noticeColumn}>
            <WorkshopPreviewFailureNotices
              actionError={preview.actionError}
              registry={preview.registry}
            />
          </div>
        ) : null}
        {/* 诊断卡收进抽屉后,主区以隐藏 live 区继续播报检查结论变化。 */}
        <p
          aria-live={projection.overlay.ariaLive}
          className={styles.visuallyHidden}
          role="status"
        >
          {projection.overlay.title}
        </p>
        <div className={styles.projections}>
          <div className={styles.mainColumn}>
            <WorkshopPreviewGraphSurface
              active
              conflictActions={preview.actions}
              headerStats={workshopPreviewHeaderStats(preview.state)}
              selectComponent={preview.actions.selectComponent}
              onSelectedNodeIdChange={setSelectedNodeId}
              projection={projection}
              renderOverlay={false}
            />
          </div>
          <div className={styles.inspectorColumn}>
            <LocalPreviewSelectedNodeInspector
              applyPackageContentAction={preview.actions.applyPackageContent}
              applySwitchAction={preview.actions.applyDirectSwitch}
              checking={busy || preview.state.analysis.status === 'checking'}
              graph={projection.graph}
              loadEntryContentDetail={preview.localDetails.loadEntryContent}
              loadNodeDetail={preview.localDetails.loadNode}
              revision={preview.revision}
              selectedNodeId={selectedNodeId}
              setPackageIntent={preview.actions.setPackageIntent}
            />
          </div>
        </div>
      </section>
      <LocalPreviewInspectionDrawer
        diff={projection.diff}
        nodes={projection.graph.nodes}
        overlay={projection.overlay}
      />
    </div>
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

  const renderLayout = ({
    action,
    details,
    mobileAction,
    previewAction,
  }: Readonly<{
    action: ReactNode;
    details: ReactNode;
    mobileAction: ReactNode;
    previewAction?: ReactNode;
  }>) => (
    <LocalPreviewWorkspaceLayout
      headerAction={action}
      mobileAction={mobileAction}
      preview={preview}
      previewAction={previewAction}
      selection={selection}
      setup={details}
    />
  );

  return embedMode === 'embed' ? (
    <WorkshopTavernSnapshotPicker preview={preview}>
      {renderLayout}
    </WorkshopTavernSnapshotPicker>
  ) : (
    <WorkshopPreviewFilePicker preview={preview} selection={selection}>
      {renderLayout}
    </WorkshopPreviewFilePicker>
  );
}

export function LocalPreviewWorkspace() {
  return <LocalPreviewWorkspaceView preview={useWorkshopPreview()} />;
}
