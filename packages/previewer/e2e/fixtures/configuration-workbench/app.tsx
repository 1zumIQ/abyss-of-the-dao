import { useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Bell, Library, PenSquare, Settings, ShieldCheck } from 'lucide-react';

import { ConfigurationWorkbench, type ConfigurationEmptyCanvasFile, type ConfigurationRailToggle } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import {
  configurationDiffFixture,
  configurationNodeDetailFixture,
  configurationTestIds,
  heavyConfigurationGraph,
} from '@daoyuan/previewer/testing/configuration-overview-fixture';
import {
  createEmptyLocalPreviewProjectionV1,
  type LocalPreviewDiagnosticOverlayViewModelV1,
  type LocalPreviewGraphViewModelV1,
  type LocalPreviewUnifiedDiffViewModelV1,
} from '@daoyuan/previewer/view-model';
import { ConfigurationPageWorkbench } from '@daoyuan/previewer/workshop/panel/ConfigurationPageWorkbench';
import { LocalFilePicker } from '@daoyuan/previewer/workshop/panel/LocalFilePicker';
import { PanelActions } from '@daoyuan/previewer/workshop/panel/PanelActions';
import { TavernSnapshotPicker } from '@daoyuan/previewer/workshop/panel/TavernSnapshotPicker';
import { TavernTaskLine } from '@daoyuan/previewer/workshop/panel/TavernTaskLine';
import { useEphemeralFileSelection } from '@daoyuan/previewer/workshop/panel/useEphemeralFileSelection';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

type TavernOperation = WorkshopPreviewContextValue['tavern']['operation'];
type TavernBridge = WorkshopPreviewContextValue['tavern']['bridge'];
import {
  MobileShell,
  MobileShellDock,
  useMobileShellThemeMenuItem,
  type MobileShellLinkComponentProps,
  type MobileShellMenuItem,
} from '@daoyuan/ui/mobile-shell';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { ToastProvider } from '@daoyuan/ui/toast';
import { TavernSessionControls } from '@daoyuan/workshop-client/shell/TavernSessionControls';

// The compiled styles already carry Tailwind's preflight in its base layer; an unlayered copy would override
// every utility, Button's included.
import './fixture.css';

/*
 * The configuration page as Workshop draws it, from the URL:
 * - no query: the bare desktop workbench (phase 1's fixture);
 * - page=1: the page with its command bar or phone chrome, layout=desktop|phone, mode=file|tavern|empty,
 *   step=read|reading|loaded|verifying|confirm|saving|failed and session=connected|connecting|expired;
 * - qingyun=<name>: the package name 青云宗扩展 carries instead, such as the longest one a MOD may publish.
 */
const params = new URLSearchParams(window.location.search);
const empty = createEmptyLocalPreviewProjectionV1();
const pending = () => new Promise<never>(() => undefined);
const id = configurationTestIds;
const qingyunName = params.get('qingyun');

/** The heavy configuration, with 青云宗扩展 under the URL's name when it gives one. */
function configurationGraph(): LocalPreviewGraphViewModelV1 {
  const graph = heavyConfigurationGraph();
  if (qingyunName === null) return graph;
  return {
    ...graph,
    nodes: graph.nodes.map((node) => (
      node.nodeId === id.qingyun ? { ...node, label: { kind: 'named', name: qingyunName } } : node
    )),
  };
}

// Item details load as the Worker would answer: the inspector draws the item's switch, actions and entries.
const fixtureGraph = configurationGraph();
const loadNode: WorkshopPreviewContextValue['localDetails']['loadNode'] = async (request) => (
  configurationNodeDetailFixture(fixtureGraph, request)
);

const overlay = (tavern: boolean): LocalPreviewDiagnosticOverlayViewModelV1 => ({
  state: 'conflict',
  ariaLive: 'polite',
  items: [
    {
      code: 'DEPENDENCY_CONFLICT',
      severity: 'blocked',
      nodeIds: [id.qingyun, id.leijie],
      edgeIds: [],
      unresolvedRelationIds: [],
      details: [],
      omittedDetailCount: 0,
      explanations: [],
    },
    // The runtime notice only Tavern gives: its snapshot says character scripts are off in Tavern Helper.
    ...(tavern ? [{
      code: 'TAVERN_CHARACTER_SCRIPTS_DISABLED' as const,
      severity: 'warning' as const,
      nodeIds: [],
      edgeIds: [],
      unresolvedRelationIds: [],
      details: [],
      omittedDetailCount: 0,
      explanations: [],
    }] : []),
  ],
  minimumConflict: null,
  highlightedNodeIds: [id.qingyun, id.leijie],
  highlightedEdgeIds: [],
  highlightedUnresolvedRelationIds: [],
});

const diff: LocalPreviewUnifiedDiffViewModelV1 = configurationDiffFixture();

const PREPARED = { snapshotId: 'snapshot_0123456789', previewId: 'preview_0123456789', planHash: 'a'.repeat(64) };

function tavernState(step: string, session: string): Pick<WorkshopPreviewContextValue, 'tavern'>['tavern'] & { card: boolean } {
  const card = !['read', 'reading'].includes(step);
  const operation: TavernOperation = step === 'reading' ? { status: 'capturing' }
    : step === 'verifying' ? { status: 'preparing' }
      : step === 'confirm' ? { status: 'prepared', preview: PREPARED }
        : step === 'saving' ? { status: 'applying', preview: PREPARED, state: { state: 'mutating' } }
          : step === 'failed' ? {
            status: 'failed',
            action: 'apply',
            message: { kind: 'text', key: 'checkIncomplete' },
            diagnostic: { code: 'preflight-incomplete', operation: 'tavern-apply', stage: 'preflight', outcome: 'not_sent' },
          }
            : { status: 'idle' };
  const bridge: TavernBridge = session === 'connecting' ? { status: 'connecting' }
    : session === 'expired' ? { status: 'invalidated', reason: 'closed', dismissible: true }
      : { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: step !== 'saving' };
  return { bridge, operation, snapshotAvailable: card && session !== 'connecting', card: card && session !== 'connecting' };
}

function createPreview(mode: string, step: string, session: string): WorkshopPreviewContextValue {
  const tavern = mode === 'tavern';
  const tavernValue = tavern ? tavernState(step, session) : null;
  const hasCard = mode === 'file' || (tavernValue?.card ?? false);
  return {
    presentMessage: () => 'Checks incomplete',
    state: {
      analysis: { status: 'verdict', verdict: 'invalid', reason: null },
      readOnly: false,
      card: hasCard ? { status: 'exact', coreVersion: '5.5.0' } : null,
      baseline: 0,
      undoDepth: hasCard ? 3 : 0,
      packageIntentDirection: null,
      projection: hasCard ? {
        ...empty,
        kind: 'resolved',
        graph: configurationGraph(),
        overlay: overlay(tavern),
        diff,
        capabilities: { repair: true, tavernApply: tavern ? { mode: 'source-target' } : null },
      } as WorkshopPreviewContextValue['state']['projection'] : empty,
    },
    revision: 1,
    actionError: null,
    registry: { status: 'available', source: 'current', error: null },
    tavern: tavernValue
      ? { bridge: tavernValue.bridge, operation: tavernValue.operation, snapshotAvailable: tavernValue.snapshotAvailable }
      : { bridge: { status: 'unavailable' }, operation: { status: 'idle' }, snapshotAvailable: false },
    localDetails: { loadNode, loadEntryContent: pending },
    actions: {
      activateTavernBridge: async () => undefined,
      start: async () => true,
      importCardFile: async () => true,
      captureTavernSnapshot: async () => true,
      setPackageIntent: async () => true,
      repair: async () => 'applied' as const,
      undo: async () => true,
      resetChanges: async () => true,
      applyDirectSwitch: async () => true,
      applyPackageContent: async () => true,
      restoreReplacementTargets: async () => true,
      prepareTavernApply: async () => null,
      applyTavernPrepared: async () => true,
      cancelTavernPrepared: async () => undefined,
    },
  };
}

function FixtureLink({ href, children, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} onClick={(event) => event.preventDefault()}>{children}</a>;
}

// The Workshop shell's phone tabs, brand mark and ⋯ footer (WorkshopMobileShell), with three unread notifications.
const tabs = [
  { key: 'directory', label: 'Directory', icon: Library, href: '#directory' },
  { key: 'configuration', label: 'Settings', ariaLabel: 'Local configuration', icon: Settings, href: '#configuration', active: true },
  { key: 'create', label: 'Create', icon: PenSquare, href: '#create' },
  { key: 'admin', label: 'Admin', icon: ShieldCheck, href: '#admin' },
];
const UNREAD = 3;

function useShellFooter(): readonly MobileShellMenuItem[] {
  const theme = useMobileShellThemeMenuItem();
  return [
    { kind: 'action', key: 'notifications', label: 'Notifications', icon: Bell, trailing: `${UNREAD} unread` },
    theme,
    { kind: 'action', key: 'settings', label: 'Settings', icon: Settings },
  ];
}

/** The map's header strip as the page fills it, with the design's counts: the fixture carries no package selections. */
function headerStats(hasCard: boolean) {
  const count = (value: string) => (hasCard ? value : '0');
  return [
    { id: 'character-card', label: 'Character card', value: hasCard ? 'Loaded' : 'Not selected', emphasis: 'identity' },
    { id: 'core', label: 'Core', value: hasCard ? 'v5.5.0' : 'Unconfirmed', emphasis: 'identity' },
    { id: 'installed', label: 'Installed', value: count('287'), emphasis: 'count' },
    { id: 'adjustments', label: 'Adjustments', value: count('4'), emphasis: 'count' },
    { id: 'locked', label: 'Locked', value: count('1'), emphasis: 'count' },
    { id: 'remove', label: 'Remove', value: count('1'), emphasis: 'count' },
  ] as const;
}

function Layout({
  emptyCanvas,
  preview,
  phone,
  surface,
  task,
  setup,
  fileName,
  mobileAction,
  menuItems,
}: Readonly<{
  emptyCanvas?: ConfigurationEmptyCanvasFile;
  preview: WorkshopPreviewContextValue;
  phone: boolean;
  surface: 'file' | 'tavern';
  task: ReactNode;
  setup: ReactNode;
  fileName: string | null;
  mobileAction: ReactNode;
  menuItems: readonly MobileShellMenuItem[];
}>) {
  return (
    <>
      <MobileShellDock>{mobileAction}</MobileShellDock>
      <ConfigurationPageWorkbench
        actions={<PanelActions bare onRepairFeedback={() => undefined} preview={preview} />}
        busy={false}
        emptyCanvas={emptyCanvas}
        feedback={null}
        fileName={fileName}
        headerStats={headerStats(preview.state.card !== null)}
        heading={(
          <>
            <h1>Configuration</h1>
            <HelpHint label="Configuration">Select a character card to see its installed content and how it fits together.</HelpHint>
          </>
        )}
        layout={phone ? 'phone' : 'desktop'}
        menuItems={menuItems}
        menuLabel="Configuration menu"
        onSelectedNodeIdChange={() => undefined}
        phoneChecksAction={<PanelActions onRepairFeedback={() => undefined} preview={preview} repairOnly />}
        preview={preview}
        selectedNodeId={null}
        setup={surface === 'tavern' ? <TavernTaskLine preview={preview} /> : setup}
        surface={surface}
        task={task}
        title="Configuration"
      />
    </>
  );
}

function Page() {
  const phone = params.get('layout') === 'phone';
  const mode = params.get('mode') ?? 'file';
  const step = params.get('step') ?? 'confirm';
  const session = params.get('session') ?? 'connected';
  const [preview] = useState(() => createPreview(mode, step, session));
  const fileSelection = useEphemeralFileSelection(preview.actions);
  // The file the card was read from, as the page names it after an import.
  const selection = mode === 'file' ? { ...fileSelection, selectedFileName: '林婉儿.json' } : fileSelection;
  const surface = mode === 'tavern' ? 'tavern' : 'file';
  const bridge = preview.tavern.bridge;
  const footer = useShellFooter();
  return (
    <MobileShell
      appearance="bar"
      brand="DaoYuan Workshop"
      brandMarkSrc="/daoyuan-logo.png"
      linkComponent={FixtureLink}
      menuBadgeCount={UNREAD}
      menuFooterItems={footer}
      tabs={tabs}
      title="Configuration"
    >
      {surface === 'tavern' ? (
        <header className="fixture-header">
          <strong>DaoYuan Workshop</strong>
          <TavernSessionControls
            dismissible={'dismissible' in bridge ? bridge.dismissible : false}
            onDismiss={() => undefined}
            status={bridge.status}
          />
        </header>
      ) : null}
      <main className="c-workshop-main fixture-page" data-layout={phone ? 'phone' : 'desktop'}>
        {surface === 'tavern' ? (
          <TavernSnapshotPicker preview={preview}>
            {({ action, mobileAction, mobileMenuItems, previewAction }) => (
              <Layout
                fileName={null}
                menuItems={mobileMenuItems}
                mobileAction={mobileAction}
                phone={phone}
                preview={preview}
                setup={null}
                surface="tavern"
                task={<>{action}{previewAction}</>}
              />
            )}
          </TavernSnapshotPicker>
        ) : (
          <LocalFilePicker preview={preview} selection={selection}>
            {({ action, details, emptyCanvas, mobileAction }) => (
              <Layout
                emptyCanvas={emptyCanvas}
                fileName={mode === 'file' ? '林婉儿.json' : null}
                menuItems={[]}
                mobileAction={mobileAction}
                phone={phone}
                preview={preview}
                setup={details}
                surface="file"
                task={action}
              />
            )}
          </LocalFilePicker>
        )}
      </main>
    </MobileShell>
  );
}

/** The host's top-bar toggle, exposed so a browser check can fold and open the Browse rail. */
function useFixtureRailToggle(control: ConfigurationRailToggle | null): void {
  (window as Window & { configurationRailToggle?: ConfigurationRailToggle | null }).configurationRailToggle = control;
}

function Workbench() {
  return (
    <main>
      <ConfigurationWorkbench
        graph={heavyConfigurationGraph()}
        overlay={overlay(false)}
        diff={diff}
        hasCard
        revision={1}
        checking={false}
        applyPackageContentAction={async () => true}
        applySwitchAction={async () => true}
        restoreReplacementTargets={async () => true}
        loadEntryContentDetail={pending}
        loadNodeDetail={loadNode}
        setPackageIntent={async () => true}
        undoDepth={3}
        mutationDisabled={false}
        onUndo={() => undefined}
        onResetAll={() => undefined}
        commandBar={({ openChecks }) => (
          <button onClick={openChecks} type="button">Verdict</button>
        )}
        useRailToggle={useFixtureRailToggle}
      />
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing fixture root');
createRoot(root).render(<ToastProvider>{params.has('page') ? <Page /> : <Workbench />}</ToastProvider>);
