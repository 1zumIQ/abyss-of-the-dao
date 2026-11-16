'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';
import { getLocalPreviewDiagnosticOverlayCopy } from '@daoyuan/previewer/ui/components/LocalPreviewDiagnosticOverlay';


import { Waypoints } from 'lucide-react';
import { useEffect, useMemo, type ReactNode } from 'react';

import {
  MobileShellChrome,
  MobileShellDock,
  type MobileShellMenuItem,
} from '@daoyuan/ui/mobile-shell';
import {
  LocalPreviewSelectedNodeInspector,
} from '@daoyuan/previewer/ui/components/LocalPreviewSelectedNodeInspector';
import { PanelActions } from '@daoyuan/previewer/workshop/panel/PanelActions';
import { LocalFilePicker } from '@daoyuan/previewer/workshop/panel/LocalFilePicker';
import { GraphSurface } from '@daoyuan/previewer/workshop/panel/GraphSurface';
import { TavernSnapshotPicker } from '@daoyuan/previewer/workshop/panel/TavernSnapshotPicker';
import { useRepairFeedback } from '@daoyuan/previewer/workshop/panel/useRepairFeedback';
import { workshopPreviewHeaderStats } from '@daoyuan/previewer/workshop/panel/presentation';
import {
  useEphemeralFileSelection,
  type EphemeralFileSelection,
} from '@daoyuan/previewer/workshop/panel/useEphemeralFileSelection';
import {
  useWorkshopPreview,
  type WorkshopPreviewContextValue,
} from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { WorkshopPreviewFailureNotices } from '@daoyuan/previewer/workshop/session/WorkshopPreviewFailureNotices';
import { WorkshopMigrationHandoffConsumer } from '@daoyuan/previewer/workshop/session/WorkshopMigrationHandoffConsumer';
import {
  useEmbedMode,
} from '@daoyuan/workshop-client/shell/use-embed-mode';
import { useHistoryEntryState } from '@daoyuan/workshop-client/shell/use-history-entry-state';
import { HelpHint } from '@daoyuan/ui/help-hint';

import { useConfigurationMediaQuery } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';

import { LocalPreviewDesktopWorkbench } from './LocalPreviewDesktopWorkbench';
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
const NO_MOBILE_MENU_ITEMS: readonly MobileShellMenuItem[] = [];

/** The desktop workbench starts at 64rem, where the page stops scrolling; the server renders it. */
const DESKTOP_WORKBENCH_QUERY = '(min-width: 64rem)';

function LocalPreviewWorkspaceLayout({
  headerAction,
  mobileAction,
  mobileMenuItems = NO_MOBILE_MENU_ITEMS,
  preview,
  previewAction,
  selection,
  setup,
  surface,
}: Readonly<{
  headerAction?: ReactNode;
  mobileAction?: ReactNode;
  mobileMenuItems?: readonly MobileShellMenuItem[];
  preview: WorkshopPreviewContextValue;
  previewAction?: ReactNode;
  selection: EphemeralFileSelection;
  setup?: ReactNode;
  surface: 'file' | 'tavern';
}>) {
  const translateCopy = useTranslations(messages);
  const desktop = useConfigurationMediaQuery(DESKTOP_WORKBENCH_QUERY, true);
  const mobileMenu = useMemo(() => (mobileMenuItems.length > 0 ? {
    label: translateCopy("localpreviewpageheader.mobileMenu"),
    items: mobileMenuItems,
  } : undefined), [mobileMenuItems, translateCopy]);
  const translatePreview = useTranslations(localPreviewGraphMessages);
  // The selected graph node belongs to this history entry: returning to the page reselects it.
  const [selectedNodeId, recordSelectedNodeId] = useHistoryEntryState<string | null>(
    'local-preview-selected-node',
    null,
    (value) => (typeof value === 'string' ? value : null),
  );
  const busy = selection.importing;
  const repairFeedback = useRepairFeedback();
  const { card, projection } = preview.state;
  const headerStats = useMemo(
    () => workshopPreviewHeaderStats(card, projection.packages, translatePreview),
    [card, projection.packages, translatePreview],
  );
  const previewFeedback = preview.actionError !== null || preview.registry.status === 'unavailable' ? (
    <WorkshopPreviewFailureNotices
      presentMessage={preview.presentMessage}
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

  const verdictAnnouncement = (
    <p
      aria-live={projection.overlay.ariaLive}
      className="sr-only"
      role="status"
    >
      {getLocalPreviewDiagnosticOverlayCopy(projection.overlay, projection.graph.verdict, translatePreview).title}
    </p>
  );

  if (desktop) {
    return (
      <div className={styles.viewport} data-layout="workbench">
        {previewFeedback}
        <MobileShellChrome
          menu={mobileMenu}
          title={translateCopy("localpreviewpageheader.configuration")}
        />
        <MobileShellDock>{mobileAction}</MobileShellDock>
        <section
          aria-labelledby="local-preview-page-title"
          className={styles.workbench}
        >
          {verdictAnnouncement}
          <LocalPreviewDesktopWorkbench
            actions={(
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
            busy={busy}
            headerStats={headerStats}
            onSelectedNodeIdChange={recordSelectedNodeId}
            preview={preview}
            selectedNodeId={selectedNodeId}
            setup={setupBarContent}
            surface={surface}
          />
        </section>
      </div>
    );
  }

  return (
    <div className={styles.viewport}>
      {previewFeedback}
      <MobileShellChrome
        menu={mobileMenu}
        title={translateCopy("localpreviewpageheader.configuration")}
      />
      <MobileShellDock>{mobileAction}</MobileShellDock>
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
        {verdictAnnouncement}
        <div className={styles.projections}>
          <div className={styles.mainColumn}>
            <GraphSurface
              active
              conflictActions={preview.actions}
              headerStats={headerStats}
              selectComponent={preview.actions.selectComponent}
              initialSelectedNodeId={selectedNodeId}
              onSelectedNodeIdChange={recordSelectedNodeId}
              projection={projection}
              renderOverlay={false}
            />
            <LocalPreviewInspectionDrawer
              diff={projection.diff}
              graph={projection.graph}
              overlay={projection.overlay}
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

  const surface = embedMode === 'embed' ? 'tavern' : 'file';
  const renderLayout = ({
    action,
    details,
    mobileAction,
    mobileMenuItems,
    previewAction,
  }: Readonly<{
    action: ReactNode;
    details: ReactNode;
    mobileAction: ReactNode;
    mobileMenuItems?: readonly MobileShellMenuItem[];
    previewAction?: ReactNode;
  }>) => (
    <LocalPreviewWorkspaceLayout
      headerAction={action}
      mobileAction={mobileAction}
      mobileMenuItems={mobileMenuItems}
      preview={preview}
      previewAction={previewAction}
      selection={selection}
      setup={details}
      surface={surface}
    />
  );

  return embedMode === 'embed' ? (
    <>
      <TavernSnapshotPicker preview={preview}>
        {renderLayout}
      </TavernSnapshotPicker>
      {/* A copy migration chosen in Settings › Migration lands here. */}
      <WorkshopMigrationHandoffConsumer preview={preview} />
    </>
  ) : (
    <LocalFilePicker preview={preview} selection={selection}>
      {renderLayout}
    </LocalFilePicker>
  );
}

export function LocalPreviewWorkspace() {
  return <LocalPreviewWorkspaceView preview={useWorkshopPreview()} />;
}
