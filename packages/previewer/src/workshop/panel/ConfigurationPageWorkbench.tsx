'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';
import { localPreviewWorkspaceMessages } from '@daoyuan/previewer/ui/workspace-messages';
import { getLocalPreviewDiagnosticOverlayCopy } from '@daoyuan/previewer/ui/components/LocalPreviewDiagnosticOverlay';

import { Maximize, RotateCcw, Shapes, Undo2 } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { useHeaderSidebarToggle } from '@daoyuan/workshop-client/shell/HeaderActions';

import {
  ConfigurationCommandBar,
  ConfigurationWorkbench,
  type ConfigurationEmptyCanvasFile,
  type ConfigurationWorkbenchPhoneControls,
} from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import type { LocalPreviewGraphHeaderStat } from '@daoyuan/previewer/ui/components/LocalPreviewGraph';
import { localPreviewOverlayToneV1 } from '@daoyuan/previewer/view-model';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import {
  MobileShellChrome,
  MobileShellFloatAction,
  MobileShellStatus,
  type MobileShellMenuItem,
  type MobileShellSearchRegistration,
  type MobileShellStatusTone,
} from '@daoyuan/ui/mobile-shell';

import styles from './workshop-preview-panel.module.css';

export interface ConfigurationPageWorkbenchProps {
  preview: WorkshopPreviewContextValue;
  /** The page's h1 and its help, drawn in the desktop command bar. */
  heading: ReactNode;
  /** The page title in the phone slot bar, and the ⋯ menu's accessible name. */
  title: string;
  menuLabel: string;
  busy: boolean;
  surface: 'file' | 'tavern';
  layout: 'desktop' | 'phone';
  headerStats: readonly LocalPreviewGraphHeaderStat[];
  /** Auto-resolve, Undo and Reset all: the command bar's on the desktop, the Checks sheet's on a phone. */
  actions: ReactNode;
  /** The file picker, or Tavern's read and save steps. */
  task: ReactNode;
  /** Auto-resolve alone, over the phone Checks tab; the page's actions when omitted. */
  phoneChecksAction?: ReactNode;
  /** The file picker's Select JSON file and drop target on the empty canvas; Tavern reads in the command bar. */
  emptyCanvas?: ConfigurationEmptyCanvasFile;
  /** File status or Tavern line; auto-resolve feedback replaces it while shown. */
  setup: ReactNode;
  /** The selected file's name, for the phone status line. */
  fileName: string | null;
  /** Auto-resolve feedback, which the phone status line shows in place of the page state while it lasts. */
  feedback: string | null;
  /** The page's own ⋯ rows before Undo, Reset all and Legend, such as Tavern's Read again during a save. */
  menuItems: readonly MobileShellMenuItem[];
  selectedNodeId: string | null;
  onSelectedNodeIdChange(nodeId: string | null): void;
}

const FIT_ICON = <Maximize aria-hidden="true" />;

/**
 * The phone page's status line, ⋯ menu, search and Fit view, registered with the shell; the Tavern session follows
 * on its own.
 */
function PhoneChrome({
  controls,
  title,
  menuLabel,
  preview,
  surface,
  hasCard,
  fileName,
  feedback,
  menuItems,
  mutationDisabled,
}: Readonly<{
  controls: ConfigurationWorkbenchPhoneControls;
  title: string;
  menuLabel: string;
  preview: WorkshopPreviewContextValue;
  surface: 'file' | 'tavern';
  hasCard: boolean;
  fileName: string | null;
  feedback: string | null;
  menuItems: readonly MobileShellMenuItem[];
  mutationDisabled: boolean;
}>) {
  const translateGraph = useTranslations(localPreviewGraphMessages);
  const translateWorkbench = useTranslations(configurationWorkbenchMessages);
  const translateWorkspace = useTranslations(localPreviewWorkspaceMessages);
  const { state, actions } = preview;
  const { projection } = state;
  const { openChecks, legendOpen, setLegendOpen, fitView } = controls;
  const phoneSearch = controls.search;
  // The page's find row opens search; the shell's field and Cancel then take the top bar.
  const search = useMemo<MobileShellSearchRegistration | undefined>(() => (phoneSearch ? {
    label: phoneSearch.label,
    placeholder: phoneSearch.placeholder,
    value: phoneSearch.value,
    onValueChange: phoneSearch.onValueChange,
    expanded: true,
    onCancel: phoneSearch.onCancel,
  } : undefined), [phoneSearch]);
  const verdict = getLocalPreviewDiagnosticOverlayCopy(projection.overlay, projection.graph.verdict, translateGraph);
  const tone = localPreviewOverlayToneV1(projection.overlay, projection.graph.verdict);
  const blocked = projection.overlay.items.filter(({ severity }) => severity === 'blocked').length;
  const pageState = blocked > 0 ? translateWorkbench('phone.status.resolve', { count: blocked }) : verdict.title;
  const undoDepth = state.undoDepth;
  const changed = projection.diff.summary.changedNodes;

  const menu = useMemo(() => {
    const items: MobileShellMenuItem[] = [...menuItems];
    if (hasCard) {
      items.push(
        {
          kind: 'action',
          key: 'configuration-undo',
          label: translateWorkbench('phone.menu.undo'),
          icon: Undo2,
          trailing: undoDepth > 0 ? translateWorkbench('phone.menu.steps', { count: undoDepth }) : undefined,
          disabled: mutationDisabled || undoDepth === 0,
          onSelect: () => void actions.undo(),
        },
        {
          kind: 'action',
          key: 'configuration-reset',
          label: translateWorkbench('phone.menu.reset'),
          icon: RotateCcw,
          trailing: changed > 0 ? translateWorkbench('phone.menu.changes', { count: changed }) : undefined,
          disabled: mutationDisabled || undoDepth === 0,
          onSelect: () => void actions.resetChanges(),
        },
        {
          kind: 'toggle',
          key: 'configuration-legend',
          label: translateWorkbench('map.legend'),
          icon: Shapes,
          checked: legendOpen,
          onCheckedChange: setLegendOpen,
        },
      );
    }
    // With unread notifications on its badge the ⋯ trigger says so; otherwise the shell names it.
    const triggerLabel = (count: number | undefined) => (count ? translateWorkbench('phone.menu.more', { count }) : undefined);
    return items.length > 0 ? { label: menuLabel, items, triggerLabel } : undefined;
  }, [actions, changed, hasCard, legendOpen, menuItems, menuLabel, mutationDisabled, setLegendOpen, translateWorkbench, undoDepth]);

  // Page state first, as a button that opens Checks; then the file. In Tavern the session's state follows.
  const label = feedback ?? (hasCard ? (
    <>
      <button
        aria-label={translateWorkbench('phone.status.open', { state: `${pageState}, ${verdict.description}` })}
        className={styles.phoneStatus}
        data-tone={tone}
        onClick={openChecks}
        type="button"
      >
        <span aria-hidden="true" className={styles.phoneStatus__dot} />
        {pageState}
      </button>
      {surface === 'file' ? (
        <span className={styles.phoneStatus__file}>
          {fileName ?? translateWorkspace('character_card_loaded_in_this_session')}
        </span>
      ) : null}
    </>
  ) : surface === 'file' ? translateWorkspace('no_file_selected') : null);
  const statusTone: MobileShellStatusTone = 'neutral';

  return (
    <>
      <MobileShellChrome menu={menu} search={search} title={title} />
      {label !== null ? <MobileShellStatus label={label} tone={statusTone} /> : null}
      {fitView ? <MobileShellFloatAction icon={FIT_ICON} label={translateWorkbench('map.fit')} onSelect={fitView} /> : null}
    </>
  );
}

/**
 * The configuration workbench as the page draws it: on the desktop a 56px command bar over the browse rail, the
 * folded overview map and the inspector; on a phone the map fills the page, the shell's status line carries the
 * verdict and the dock the page task.
 */
export function ConfigurationPageWorkbench({
  preview,
  heading,
  title,
  menuLabel,
  busy,
  surface,
  layout,
  headerStats,
  actions,
  task,
  phoneChecksAction,
  emptyCanvas,
  setup,
  fileName,
  feedback,
  menuItems,
  selectedNodeId,
  onSelectedNodeIdChange,
}: ConfigurationPageWorkbenchProps) {
  const translateGraph = useTranslations(localPreviewGraphMessages);
  const { state } = preview;
  const { projection } = state;
  const verdict = getLocalPreviewDiagnosticOverlayCopy(projection.overlay, projection.graph.verdict, translateGraph);
  const hasCard = state.card !== null || projection.graph.nodes.length > 0;
  const mutationDisabled = busy || state.readOnly || state.analysis.status === 'checking';
  // The card and core read as empty until they are known, like the counts at zero.
  const stats = useMemo(() => headerStats.map((stat) => ({
    ...stat,
    empty: stat.emphasis === 'identity'
      ? state.card === null || (stat.id === 'core' && !state.card.coreVersion)
      : stat.value === '0',
  })), [headerStats, state.card]);
  return (
    <ConfigurationWorkbench
      useRailToggle={useHeaderSidebarToggle}
      applyPackageContentAction={preview.actions.applyPackageContent}
      applySwitchAction={preview.actions.applyDirectSwitch}
      checking={busy || state.analysis.status === 'checking'}
      checksActions={phoneChecksAction ?? actions}
      commandBar={({ openChecks }) => (
        <ConfigurationCommandBar
          actions={actions}
          heading={heading}
          onOpenChecks={openChecks}
          setup={setup}
          task={task}
          verdict={{
            ...verdict,
            tone: localPreviewOverlayToneV1(projection.overlay, projection.graph.verdict),
          }}
        />
      )}
      diff={projection.diff}
      emptyCanvas={emptyCanvas}
      graph={projection.graph}
      hasCard={hasCard}
      initialSelectedNodeId={selectedNodeId}
      layout={layout}
      loadEntryContentDetail={preview.localDetails.loadEntryContent}
      loadNodeDetail={preview.localDetails.loadNode}
      mutationDisabled={mutationDisabled}
      onResetAll={() => void preview.actions.resetChanges()}
      onSelectedNodeIdChange={onSelectedNodeIdChange}
      onUndo={() => void preview.actions.undo()}
      overlay={projection.overlay}
      phoneChrome={(controls) => (
        <PhoneChrome
          controls={controls}
          menuLabel={menuLabel}
          title={title}
          feedback={feedback}
          fileName={fileName}
          hasCard={hasCard}
          menuItems={menuItems}
          mutationDisabled={mutationDisabled}
          preview={preview}
          surface={surface}
        />
      )}
      revision={preview.revision}
      setPackageIntent={preview.actions.setPackageIntent}
      stats={stats}
      surface={surface}
      tavernConnecting={surface === 'tavern'
        && (preview.tavern.bridge.status === 'connecting' || preview.tavern.bridge.status === 'unavailable')}
      undoDepth={state.undoDepth}
    />
  );
}
