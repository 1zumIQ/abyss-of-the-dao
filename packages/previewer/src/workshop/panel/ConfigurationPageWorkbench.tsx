'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';
import { localPreviewWorkspaceMessages } from '@daoyuan/previewer/ui/workspace-messages';
import { getLocalPreviewDiagnosticOverlayCopy } from '@daoyuan/previewer/ui/components/diagnostic-copy';

import { Info, Maximize, RotateCcw, Undo2 } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { useHeaderSidebarToggle } from '@daoyuan/workshop-client/shell/HeaderActions';

import {
  ConfigurationWorkbench,
  type ConfigurationEmptyCanvasFile,
  type ConfigurationRailToggle,
  type ConfigurationViewRequest,
  type ConfigurationWorkbenchPhoneControls,
} from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import { ConfigurationCommandBar, useConfigurationVerdict } from '@daoyuan/previewer/ui/components/ConfigurationCommandBar';
import { type ConfigurationSurface, configurationChecksSummary } from '@daoyuan/previewer/view-model';
import { localPreviewOverlayToneV1 } from '@daoyuan/previewer/view-model/overlay-summary';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import {
  MobileShellChrome,
  MobileShellFloatAction,
  MobileShellStatus,
  type MobileShellMenuItem,
  type MobileShellSearchRegistration,
  type MobileShellStatusTone,
} from '@daoyuan/ui/mobile-shell';

import { useConfigurationSession } from './configuration-session';
import { useTavernStatus } from './tavern-status';
import styles from './workshop-preview-panel.module.css';

export interface ConfigurationPageWorkbenchProps {
  preview: WorkshopPreviewContextValue;
  /** The page's h1 and its help, drawn in the desktop command bar. */
  heading: ReactNode;
  /** The page title in the phone slot bar, and the ⋯ menu's accessible name. */
  title: string;
  menuLabel: string;
  busy: boolean;
  surface: ConfigurationSurface;
  layout: 'desktop' | 'phone';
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
  /** Auto-resolve feedback, which the phone status line shows beside the page state while it lasts. */
  feedback: string | null;
  /** Opens Checks or Adjustments for what the page's notifications point to. */
  viewRequest?: ConfigurationViewRequest | null;
  /** The page's failure inside the phone layers that cover its notification. */
  phoneNotice?: ReactNode;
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
  surface: ConfigurationSurface;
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
    resetIcon: 'clear',
  } : undefined), [phoneSearch]);
  const verdict = getLocalPreviewDiagnosticOverlayCopy(projection.overlay, state.analysis, translateGraph);
  const tone = localPreviewOverlayToneV1(projection.overlay, state.analysis);
  const blocked = useMemo(
    () => configurationChecksSummary(projection.graph, projection.overlay).toResolve,
    [projection.graph, projection.overlay],
  );
  const pageState = tone !== 'danger' || blocked === 0
    ? verdict.title
    : projection.overlay.state === 'conflict'
      && projection.overlay.items.every(({ severity, nodeIds }) => severity !== 'blocked' || nodeIds.length > 0)
      ? blocked === 1 ? translateWorkbench('phone.status.conflict') : translateWorkbench('phone.status.conflicts', { count: blocked })
      : translateWorkbench('phone.status.resolve', { count: blocked });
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
          kind: 'action',
          key: 'configuration-legend',
          label: translateWorkbench('map.legend'),
          icon: Info,
          onSelect: () => setLegendOpen(!legendOpen),
        },
      );
    }
    // With unread notifications on its badge the ⋯ trigger says so; otherwise the shell names it.
    const triggerLabel = (count: number | undefined) => (count
      ? translateWorkbench('phone.menu.more', { count })
      : translateWorkbench('phone.menu.moreNone'));
    return items.length > 0 ? { label: menuLabel, items, triggerLabel } : undefined;
  }, [actions, changed, hasCard, legendOpen, menuItems, menuLabel, mutationDisabled, setLegendOpen, translateWorkbench, undoDepth]);

  // Page state first, as a button that opens Checks; then auto-resolve's feedback or the file. In Tavern the
  // session's state follows.
  const label = hasCard ? (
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
      {feedback !== null || surface === 'file' ? (
        <span className={styles.phoneStatus__file}>
          {feedback ?? fileName ?? translateWorkspace('character_card_loaded_in_this_session')}
        </span>
      ) : null}
    </>
  ) : surface === 'file' ? translateWorkspace('no_file_selected') : null;
  const statusTone: MobileShellStatusTone = 'neutral';

  return (
    <>
      <MobileShellChrome menu={menu} search={search} title={title} />
      {label !== null ? <MobileShellStatus label={label} tone={statusTone} /> : null}
      {fitView ? <MobileShellFloatAction icon={FIT_ICON} label={translateWorkbench('map.fit')} onSelect={fitView} /> : null}
    </>
  );
}

/** One collapse control: the top bar's leading toggle opens and collapses the Browse rail. */
function HeaderRailToggle(control: ConfigurationRailToggle) {
  useHeaderSidebarToggle(control);
  return null;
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
  actions,
  task,
  phoneChecksAction,
  emptyCanvas,
  setup,
  fileName,
  feedback,
  menuItems,
  viewRequest,
  phoneNotice,
  selectedNodeId,
  onSelectedNodeIdChange,
}: ConfigurationPageWorkbenchProps) {
  const session = useConfigurationSession(preview, { busy });
  const { hasCard, mutationDisabled } = session;
  const verdict = useConfigurationVerdict({ ...session, surface });
  const tavern = useTavernStatus(preview);
  return (
    <ConfigurationWorkbench
      {...session}
      railToggle={HeaderRailToggle}
      checksActions={phoneChecksAction ?? actions}
      commandBar={({ openChecks }) => (
        <ConfigurationCommandBar
          actions={actions}
          heading={heading}
          onOpenChecks={openChecks}
          setup={setup}
          task={task}
          verdict={verdict}
        />
      )}
      emptyCanvas={emptyCanvas}
      emptyCanvasTask={surface === 'tavern' ? task : undefined}
      initialSelectedNodeId={selectedNodeId}
      layout={layout}
      onSelectedNodeIdChange={onSelectedNodeIdChange}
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
      surface={surface}
      sourceStatus={surface === 'tavern' && (hasCard ? tavern.outdated : tavern.status !== 'none')
        ? { title: tavern.title, text: tavern.detail } : undefined}
      phoneNotice={phoneNotice}
      viewRequest={viewRequest}
    />
  );
}
