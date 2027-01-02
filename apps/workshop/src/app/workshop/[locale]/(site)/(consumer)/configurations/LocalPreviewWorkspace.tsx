'use client';
import type { ConfigurationSurface } from '@daoyuan/previewer/view-model';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';
import { getLocalPreviewDiagnosticOverlayCopy } from '@daoyuan/previewer/ui/components/diagnostic-copy';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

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
import type { ConfigurationEmptyCanvasFile, ConfigurationViewRequest } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import { useRepairFeedback } from '@daoyuan/previewer/workshop/panel/useRepairFeedback';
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

import { useMediaQuery } from '@daoyuan/ui/use-media-query';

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
  phoneNotice,
  preview,
  previewAction,
  selection,
  setup,
  surface,
  viewRequest,
}: Readonly<{
  emptyCanvas?: ConfigurationEmptyCanvasFile;
  headerAction?: ReactNode;
  input?: ReactNode;
  mobileAction?: ReactNode;
  mobileMenuItems?: readonly MobileShellMenuItem[];
  phoneNotice?: ReactNode;
  preview: WorkshopPreviewContextValue;
  previewAction?: ReactNode;
  selection: EphemeralFileSelection;
  setup?: ReactNode;
  surface: ConfigurationSurface;
  viewRequest: ConfigurationViewRequest | null;
}>) {
  const translateCopy = useTranslations(messages);
  const phone = useMediaQuery(PHONE_QUERY, false);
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
  const repairFeedback = useRepairFeedback(preview);
  const { analysis, projection } = preview.state;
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
      {getLocalPreviewDiagnosticOverlayCopy(projection.overlay, analysis, translatePreview).title}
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
          phoneNotice={phoneNotice}
          preview={preview}
          selectedNodeId={selectedNodeId}
          setup={setupBarContent}
          surface={surface}
          task={headerAction || previewAction ? <>{headerAction}{previewAction}</> : null}
          title={translateCopy("localpreviewpageheader.configuration")}
          viewRequest={viewRequest}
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
  const [viewRequest, setViewRequest] = useState<ConfigurationViewRequest | null>(null);
  const reviewChanges = useCallback(() => setViewRequest({ view: 'adjustments' }), []);

  // A session the directory already started may hold a prepared save, which another start would cancel.
  const unstarted = preview.state.analysis.reason === 'initializing';
  useEffect(() => {
    if (unstarted) void preview.actions.start();
  }, [preview.actions, unstarted]);

  const surface = embedMode === 'embed' ? 'tavern' : 'file';
  const renderLayout = ({
    action,
    details,
    input,
    emptyCanvas,
    mobileAction,
    mobileMenuItems,
    phoneNotice,
    previewAction,
  }: Readonly<{
    action: ReactNode;
    details?: ReactNode;
    input?: ReactNode;
    emptyCanvas?: ConfigurationEmptyCanvasFile;
    mobileAction: ReactNode;
    mobileMenuItems?: readonly MobileShellMenuItem[];
    phoneNotice?: ReactNode;
    previewAction?: ReactNode;
  }>) => (
    <LocalPreviewWorkspaceLayout
      emptyCanvas={emptyCanvas}
      headerAction={action}
      input={input}
      mobileAction={mobileAction}
      mobileMenuItems={mobileMenuItems}
      phoneNotice={phoneNotice}
      preview={preview}
      previewAction={previewAction}
      selection={selection}
      setup={details}
      surface={surface}
      viewRequest={viewRequest}
    />
  );

  return embedMode === 'embed' ? (
    <>
      <TavernSnapshotPicker onReview={reviewChanges} preview={preview}>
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
