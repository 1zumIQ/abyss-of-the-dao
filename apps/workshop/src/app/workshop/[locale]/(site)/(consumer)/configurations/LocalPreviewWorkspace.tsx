'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';
import { localPreviewGraphMessages } from '@/modules/local-preview/ui/components/graph-messages';
import { getLocalPreviewDiagnosticOverlayCopy } from '@/modules/local-preview/ui/components/LocalPreviewDiagnosticOverlay';


import { Waypoints } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';

import { MobileShellChrome } from '@daoyuan/ui/mobile-shell';
import {
  LocalPreviewSelectedNodeInspector,
} from '@/modules/local-preview/ui/components/LocalPreviewSelectedNodeInspector';
import { PanelActions } from '@/modules/local-preview/ui/panel/PanelActions';
import { LocalFilePicker } from '@/modules/local-preview/ui/panel/LocalFilePicker';
import { GraphSurface } from '@/modules/local-preview/ui/panel/GraphSurface';
import { TavernSnapshotPicker } from '@/modules/local-preview/ui/panel/TavernSnapshotPicker';
import { useRepairFeedback } from '@/modules/local-preview/ui/panel/useRepairFeedback';
import { workshopPreviewHeaderStats } from '@/modules/local-preview/ui/panel/presentation';
import {
  useEphemeralFileSelection,
  type EphemeralFileSelection,
} from '@/modules/local-preview/ui/panel/useEphemeralFileSelection';
import {
  useWorkshopPreview,
  type WorkshopPreviewContextValue,
} from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import { WorkshopPreviewFailureNotices } from '@/modules/local-preview/ui/session/WorkshopPreviewFailureNotices';
import {
  useEmbedMode,
} from '@/modules/shell/ui/use-embed-mode';
import { HelpHint } from '@/modules/shell/ui/HelpHint';

import { LocalPreviewInspectionDrawer } from './LocalPreviewInspectionDrawer';
import styles from './local-preview-workspace.module.css';

function LocalPreviewPageHeader({
  action,
}: Readonly<{
  action?: ReactNode;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <header
      className={`c-page-head c-page-head--compact c-page-head--mobile-hidden ${styles.pageHead}`}
    >
      <span aria-hidden="true" className={styles.pageIcon}>
        <Waypoints />
      </span>
      <div className={`c-page-head__copy ${styles.pageHeadCopy}`}>
        <div className={styles.pageHeading}>
          <h1
            className={`c-page-head__title ${styles.pageTitle}`}
            id="local-preview-page-title"
          >
            {translateCopy("localpreviewpageheader.configuration")}</h1>
          <HelpHint label={translateCopy("localpreviewpageheader.configuration")}>
            {translateCopy("localpreviewpageheader.selectACharacterCardToViewInstalledContentAnd")}</HelpHint>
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
  selection: EphemeralFileSelection;
  setup?: ReactNode;
}>) {
  const translateCopy = useTranslations(messages);
  const translatePreview = useTranslations(localPreviewGraphMessages);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const busy = selection.importing;
  const repairFeedback = useRepairFeedback();
  const { card, projection } = preview.state;
  const headerStats = useMemo(
    () => workshopPreviewHeaderStats(card, projection.packages, translatePreview),
    [card, projection.packages, translatePreview],
  );
  const previewFeedback = preview.actionError !== null || preview.registry.status === 'unavailable' ? (
    <WorkshopPreviewFailureNotices
      actionError={preview.actionError}
      registry={preview.registry}
    />
  ) : null;
  const hasSetupContent = setup !== null && setup !== undefined;
  const setupBarContent = repairFeedback.message === null ? setup : (
    <p className={styles.setupBarMessage} role="status">
      {repairFeedback.message}
    </p>
  );

  return (
    <div className={styles.viewport}>
      {previewFeedback}
      <MobileShellChrome
        leadingActions={mobileAction}
        title={translateCopy("localpreviewpageheader.configuration")}
      />
      {/* The masthead joins the page header and the file status into one panel on wider screens. */}
      <div className={styles.masthead}>
        <LocalPreviewPageHeader
          action={(
            <>
              {headerAction}
              <PanelActions
                bare
                busy={busy}
                onRepairFeedback={repairFeedback.report}
                preview={preview}
              />
              {previewAction}
            </>
          )}
        />
        {hasSetupContent || repairFeedback.message !== null ? (
          <div className={styles.setupBar}>
            {/* Auto-resolve feedback temporarily replaces the picker detail/file strip.
                Restore the original content afterward without adding layout height. */}
            {setupBarContent}
          </div>
        ) : null}
      </div>
      <section
        aria-labelledby="local-preview-page-title"
        className={styles.workspace}
      >
        {/* Keep announcing verdict changes while the diagnostic card is in the drawer. */}
        <p
          aria-live={projection.overlay.ariaLive}
          className="sr-only"
          role="status"
        >
          {getLocalPreviewDiagnosticOverlayCopy(projection.overlay, projection.graph.verdict, translatePreview).title}
        </p>
        <div className={styles.projections}>
          <div className={styles.mainColumn}>
            <GraphSurface
              active
              conflictActions={preview.actions}
              headerStats={headerStats}
              selectComponent={preview.actions.selectComponent}
              onSelectedNodeIdChange={setSelectedNodeId}
              projection={projection}
              renderOverlay={false}
            />
            <LocalPreviewInspectionDrawer
              diff={projection.diff}
              nodes={projection.graph.nodes}
              overlay={projection.overlay}
              verdict={projection.graph.verdict}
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
    </div>
  );
}

export function LocalPreviewWorkspaceView({
  preview,
}: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const selection = useEphemeralFileSelection(preview.actions);
  const embedMode = useEmbedMode();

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
    <TavernSnapshotPicker preview={preview}>
      {renderLayout}
    </TavernSnapshotPicker>
  ) : (
    <LocalFilePicker preview={preview} selection={selection}>
      {renderLayout}
    </LocalFilePicker>
  );
}

export function LocalPreviewWorkspace() {
  return <LocalPreviewWorkspaceView preview={useWorkshopPreview()} />;
}
