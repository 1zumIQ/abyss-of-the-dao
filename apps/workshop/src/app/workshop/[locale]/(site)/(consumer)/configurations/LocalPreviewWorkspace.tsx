'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';
import { getLocalPreviewDiagnosticOverlayCopy } from '@daoyuan/previewer/ui/components/diagnostic-copy';

import { useEffect, useMemo, type ReactNode } from 'react';

import {
  MobileShellChrome,
  MobileShellDock,
  type MobileShellMenuItem,
} from '@daoyuan/ui/mobile-shell';
import { PanelActions } from '@daoyuan/previewer/workshop/panel/PanelActions';
import { LocalFilePicker } from '@daoyuan/previewer/workshop/panel/LocalFilePicker';
import { TavernSnapshotPicker } from '@daoyuan/previewer/workshop/panel/TavernSnapshotPicker';
import { TavernTaskLine } from '@daoyuan/previewer/workshop/panel/TavernTaskLine';
import { ConfigurationPageWorkbench } from '@daoyuan/previewer/workshop/panel/ConfigurationPageWorkbench';
import type { ConfigurationEmptyCanvasFile } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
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
import { WorkshopInstallationDeletionHandoffConsumer } from '@daoyuan/previewer/workshop/session/WorkshopInstallationDeletionHandoffConsumer';
import {
  useEmbedMode,
} from '@daoyuan/workshop-client/shell/use-embed-mode';
import { useHistoryEntryState } from '@daoyuan/workshop-client/shell/use-history-entry-state';
import { HelpHint } from '@daoyuan/ui/help-hint';

import { useConfigurationMediaQuery } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';

import styles from './local-preview-workspace.module.css';

const NO_MOBILE_MENU_ITEMS: readonly MobileShellMenuItem[] = [];

/**
 * Phones (≤40rem) get the phone page: the shell's slot bar, dock and tab bar around a map that fills the screen.
 * From 40rem the desktop workbench draws, its rail folded to icons below 90rem; the server renders the desktop.
 */
const PHONE_QUERY = '(max-width: 40rem)';

function LocalPreviewWorkspaceLayout({
  emptyCanvas,
  headerAction,
  input,
  mobileAction,
  mobileMenuItems = NO_MOBILE_MENU_ITEMS,
  preview,
  previewAction,
  selection,
  setup,
  surface,
}: Readonly<{
  emptyCanvas?: ConfigurationEmptyCanvasFile;
  headerAction?: ReactNode;
  input?: ReactNode;
  mobileAction?: ReactNode;
  mobileMenuItems?: readonly MobileShellMenuItem[];
  preview: WorkshopPreviewContextValue;
  previewAction?: ReactNode;
  selection: EphemeralFileSelection;
  setup?: ReactNode;
  surface: 'file' | 'tavern';
}>) {
  const translateCopy = useTranslations(messages);
  const phone = useConfigurationMediaQuery(PHONE_QUERY, false);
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
    () => workshopPreviewHeaderStats(card, projection.packages, projection.diff.summary.changedNodes, translatePreview),
    [card, projection.packages, projection.diff.summary.changedNodes, translatePreview],
  );
  const previewFeedback = preview.actionError !== null || preview.registry.status === 'unavailable' ? (
    <WorkshopPreviewFailureNotices
      presentMessage={preview.presentMessage}
      actionError={preview.actionError}
      registry={preview.registry}
    />
  ) : null;
  const setupBarContent = repairFeedback.message === null
    ? surface === 'tavern' ? <TavernTaskLine preview={preview} /> : setup
    : (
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

  return (
    <div className={styles.viewport} data-layout={phone ? 'phone' : 'workbench'}>
      {input}
      {previewFeedback}
      {/* The phone page registers its own chrome: its status line and the ⋯ rows it adds. */}
      {phone ? null : (
        <MobileShellChrome
          menu={mobileMenu}
          title={translateCopy("localpreviewpageheader.configuration")}
        />
      )}
      <MobileShellDock>{mobileAction}</MobileShellDock>
      <section
        aria-label={phone ? translateCopy("localpreviewpageheader.configuration") : undefined}
        aria-labelledby={phone ? undefined : 'local-preview-page-title'}
        className={styles.workbench}
      >
        {verdictAnnouncement}
        <ConfigurationPageWorkbench
          actions={(
            <PanelActions
              bare
              busy={busy}
              onRepairFeedback={repairFeedback.report}
              preview={preview}
            />
          )}
          busy={busy}
          emptyCanvas={emptyCanvas}
          feedback={repairFeedback.message}
          fileName={selection.selectedFileName}
          headerStats={headerStats}
          heading={(
            <>
              <h1 id="local-preview-page-title">{translateCopy("localpreviewpageheader.configuration")}</h1>
              <HelpHint label={translateCopy("localpreviewpageheader.configuration")}>
                {translateCopy("localpreviewpageheader.selectACharacterCardToViewInstalledContentAnd")}</HelpHint>
            </>
          )}
          layout={phone ? 'phone' : 'desktop'}
          menuItems={mobileMenuItems}
          menuLabel={translateCopy("localpreviewpageheader.mobileMenu")}
          phoneChecksAction={(
            <PanelActions
              busy={busy}
              onRepairFeedback={repairFeedback.report}
              preview={preview}
              repairOnly
            />
          )}
          onSelectedNodeIdChange={recordSelectedNodeId}
          preview={preview}
          selectedNodeId={selectedNodeId}
          setup={setupBarContent}
          surface={surface}
          task={headerAction || previewAction ? <>{headerAction}{previewAction}</> : null}
          title={translateCopy("localpreviewpageheader.configuration")}
        />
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
    input,
    emptyCanvas,
    mobileAction,
    mobileMenuItems,
    previewAction,
  }: Readonly<{
    action: ReactNode;
    details: ReactNode;
    input?: ReactNode;
    emptyCanvas?: ConfigurationEmptyCanvasFile;
    mobileAction: ReactNode;
    mobileMenuItems?: readonly MobileShellMenuItem[];
    previewAction?: ReactNode;
  }>) => (
    <LocalPreviewWorkspaceLayout
      emptyCanvas={emptyCanvas}
      headerAction={action}
      input={input}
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
      {/* A copy migration or an installation deletion chosen in Settings › Migration lands here. */}
      <WorkshopMigrationHandoffConsumer preview={preview} />
      <WorkshopInstallationDeletionHandoffConsumer preview={preview} />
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
