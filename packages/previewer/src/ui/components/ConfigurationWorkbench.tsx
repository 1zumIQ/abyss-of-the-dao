'use client';

import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise } from '@daoyuan/effect-kit/run';
import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewExplorerMessages } from '@daoyuan/previewer/ui/explorer-messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';

import { cn } from '@daoyuan/ui/cn';
import { animateGridReflow } from '@daoyuan/ui/grid-reflow';
import { IdCard } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';

import {
  configurationCategories,
  configurationChecksSummary,
  configurationEntryTitlesFromDiff,
  configurationItemStatuses,
  configurationItemType,
  configurationPublisherKey,
  createConfigurationSearchIndex,
  focusConfigurationGraph,
  foldConfigurationGraph,
  localPreviewViewModelNodeId,
  searchConfiguration,
  type ConfigurationCategoryIdV1,
  type ConfigurationEntryTitleV1,
  type ConfigurationFocusDepthV1,
  type ConfigurationOverviewGroupNodeV1,
  type ConfigurationOverviewMissingNodeV1,
  type ConfigurationOverviewNodeV1,
  type ConfigurationOverviewV1,
  type ConfigurationSearchHitV1,
  type LocalPreviewBundle,
  type LocalPreviewDiagnosticOverlayViewModelV1,
  type ConfigurationItemStatusV1,
  type LocalPreviewGraphEdgeViewModelV1,
  type LocalPreviewGraphNodeViewModelV1,
  type LocalPreviewGraphViewModelV1,
  type LocalPreviewInteractionNodeV1,
  type LocalPreviewUnifiedDiffViewModelV1,
} from '@daoyuan/previewer/view-model';

import type { LocalPreviewConflictNodeAction } from './conflict-action';
import { entryKindLabel, entryTitle } from './entry-presentation';
import { localPreviewNodeLabelText } from './node-label-text';
import {
  CONFIGURATION_BROWSE_SIDEBAR_ID,
  ConfigurationBrowseRail,
  ConfigurationCategoryTiles,
  ConfigurationSearchField,
  ConfigurationSearchResults,
  configurationHitId,
  configurationVisibleHits,
  type ConfigurationSearchScopeFilter,
} from './configuration/ConfigurationBrowseRail';
import { ConfigurationCategoryList, type ConfigurationListRow } from './configuration/ConfigurationCategoryList';
import { Button } from '@daoyuan/ui/button';
import {
  ConfigurationChecksPane,
  ConfigurationDetails,
  ConfigurationInspector,
  configurationItemSheetIdentity,
  type ConfigurationInspectorProps,
  type ConfigurationInspectorSelection,
  type ConfigurationInspectorTab,
} from './configuration/ConfigurationInspector';
import { ConfigurationMap, type ConfigurationMapStat } from './configuration/ConfigurationMap';

import {
  ConfigurationPhone,
  ConfigurationPhoneBack,
  type ConfigurationPhoneChecksTab,
  type ConfigurationPhoneSheet,
} from './configuration/ConfigurationPhone';
import { ConfigurationDiffList } from './configuration/ConfigurationDiffList';
import {
  configurationGroupFacts,
  configurationGroupName,
  configurationGroupTitle,
  configurationItemRemoving,
  configurationItemStatusText,
  configurationItemVersion,
  configurationMissingTarget,
  configurationPublisherName,
  configurationPublisherText,
  configurationTypeText,
} from './configuration/configuration-text';
import styles from './configuration/configuration.module.css';

/** The rail lists categories with labels from 90rem (1440px); below it collapses to icons with counts. */
const WIDE_RAIL_QUERY = '(min-width: 90rem)';
/**
 * The same breakpoint for a workbench that takes its breakpoints from its own width: the page's 90rem viewport
 * less its 1rem gutters. The stylesheet's container rules use the same widths.
 */
const WIDE_RAIL_WIDTH_REM = 88;

/** Whether an element is at least `rem` wide, followed as it resizes; false until measured or when not enabled. */
function useWidthAtLeast(ref: RefObject<HTMLElement | null>, rem: number, enabled: boolean): boolean {
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    const measure = () => {
      const rootSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setWide(element.getBoundingClientRect().width >= rem * rootSize);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled, ref, rem]);
  return wide;
}

function subscribeMedia(query: string) {
  return (onChange: () => void) => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
    const media = window.matchMedia(query);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  };
}

/** Whether a media query matches; the server and environments without matchMedia take `fallback`. */
export function useConfigurationMediaQuery(query: string, fallback: boolean): boolean {
  const subscribe = useMemo(() => subscribeMedia(query), [query]);
  return useSyncExternalStore(
    subscribe,
    () => (typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : fallback),
    () => fallback,
  );
}

/** The file picker's part on the empty canvas: its own Select JSON file and the drop it takes. */
export type ConfigurationEmptyCanvasFile = Readonly<{
  /** The primary Select JSON file, through the picker's input. */
  action: ReactNode;
  disabled: boolean;
  /** A JSON file dropped on the canvas, through the picker's own import, size limit and validation. */
  onDropFile(file: File): void;
}>;

function draggingFiles(event: DragEvent<HTMLElement>): boolean {
  return [...event.dataTransfer.types].includes('Files');
}

/** What the file input accepts: `.json,application/json`. */
function isJsonFile(file: File): boolean {
  return file.type === 'application/json' || /\.json$/iu.test(file.name);
}

/**
 * The canvas before a card is read: a dashed drop box with what the graph will show. With a file picker it holds
 * Select JSON file and takes a dropped JSON file through the same import; Tavern reads from the command bar.
 */
function EmptyCanvas({
  surface,
  file,
  task,
}: Readonly<{ surface: 'file' | 'tavern'; file?: ConfigurationEmptyCanvasFile; task?: ReactNode }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const tavern = surface === 'tavern';
  const picker = tavern ? undefined : file;
  const droppable = picker !== undefined;
  const dropTarget = picker ? {
    onDragEnter: (event: DragEvent<HTMLDivElement>) => {
      if (!draggingFiles(event)) return;
      event.preventDefault();
      depth.current += 1;
      setDragging(!picker.disabled);
    },
    onDragOver: (event: DragEvent<HTMLDivElement>) => {
      if (!draggingFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = picker.disabled ? 'none' : 'copy';
    },
    onDragLeave: () => {
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    },
    onDrop: (event: DragEvent<HTMLDivElement>) => {
      if (!draggingFiles(event)) return;
      event.preventDefault();
      depth.current = 0;
      setDragging(false);
      const dropped = event.dataTransfer.files[0];
      if (dropped && !picker.disabled && isJsonFile(dropped)) picker.onDropFile(dropped);
    },
  } : {};
  return (
    <div className={styles.canvas} data-empty="" {...dropTarget}>
      <div className={styles.empty}>
        <div
          aria-label={droppable ? t('map.empty.dropZone') : undefined}
          className={styles.drop}
          data-dragging={dragging || undefined}
          role={droppable ? 'region' : undefined}
        >
          <span aria-hidden="true" className={styles.drop__icon}><IdCard /></span>
          <h3>{t(tavern ? 'map.emptyTavern.title' : 'map.empty.title')}</h3>
          <p>{t(tavern ? 'map.emptyTavern.text' : 'map.empty.text')}</p>
          {/* Tavern's card offers the page task, Read character or its busy step, as the board does. */}
          {tavern ? task ?? null : picker ? picker.action : null}
          <p className={styles.drop__hint}>
            {t(tavern ? 'map.emptyTavern.hint' : droppable ? 'map.empty.dropHint' : 'map.empty.hint')}
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * A list row's end: its version after a mark for what happens to it, as the board writes them: "!" needs action,
 * "+" installs, "↑" changes version, "−" uninstalls; an available update follows the version.
 */
function listRowEnd(node: LocalPreviewGraphNodeViewModelV1, status: ConfigurationItemStatusV1): string {
  const version = configurationItemVersion(node) ?? '';
  const mark = node.change === 'added' ? '+'
    : node.change === 'removed' ? '−'
      : node.change === 'version-changed' ? '↑'
        : status === 'action' ? '!' : null;
  if (mark) return version ? `${mark} ${version}` : mark;
  return node.availableUpdateVersion !== null && version ? `${version} ↑` : version;
}

function edgeRange(edge: LocalPreviewGraphEdgeViewModelV1): string | null {
  return edge.declarations.proposed[0]?.range ?? edge.declarations.actual[0]?.range ?? null;
}

type Selection =
  | Readonly<{ kind: 'item'; id: string; entryId?: string | undefined }>
  | Readonly<{ kind: 'group'; id: string; group: ConfigurationOverviewGroupNodeV1 }>
  | Readonly<{ kind: 'missing'; id: string; missing: ConfigurationOverviewMissingNodeV1 }>;

type Panel =
  | Readonly<{ kind: 'category'; id: ConfigurationCategoryIdV1 }>
  | Readonly<{ kind: 'group'; id: string; group: ConfigurationOverviewGroupNodeV1 }>;

export type ConfigurationWorkbenchCommandBarControls = Readonly<{
  /** Show the Checks tab over the whole card. */
  openChecks(): void;
}>;

/** The phone's search while it is open: the shell's top bar field drives the workbench's query. */
export type ConfigurationPhoneSearch = Readonly<{
  label: string;
  placeholder: string;
  value: string;
  onValueChange(value: string): void;
  onCancel(): void;
}>;

/** What the phone page's shell registrations (status line, ⋯ menu, search and float slot) can do on the workbench. */
export type ConfigurationWorkbenchPhoneControls = ConfigurationWorkbenchCommandBarControls & Readonly<{
  legendOpen: boolean;
  setLegendOpen(open: boolean): void;
  /** Search, while the page's find row opened it; null otherwise. */
  search: ConfigurationPhoneSearch | null;
  /** Fit view, for the shell's float slot: shown while a card is read and no sheet is open. */
  fitView: (() => void) | null;
}>;

type DetailProps = Pick<
  ConfigurationInspectorProps,
  | 'applyPackageContentAction'
  | 'applySwitchAction'
  | 'checking'
  | 'loadEntryContentDetail'
  | 'restoreReplacementTargets'
  | 'revision'
  | 'setPackageIntent'
>;

/** The Browse rail as a host top bar toggle sees it. */
export interface ConfigurationRailToggle {
  expanded: boolean;
  /** The rail element's id. */
  controls: string;
  label: string;
  onToggle(): void;
}

const noRailToggle = (): void => undefined;
// The collator String#localeCompare would build for each comparison.
const publisherLabelCollator = new Intl.Collator();

export interface ConfigurationWorkbenchProps extends DetailProps {
  bundles?: readonly LocalPreviewBundle[];
  poolNotice?: ReactNode;
  graph: LocalPreviewGraphViewModelV1;
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  diff: LocalPreviewUnifiedDiffViewModelV1;
  /** Whether a character card is read; before that the workbench shows its empty states. */
  hasCard: boolean;
  stats?: readonly ConfigurationMapStat[];
  loadNodeDetail: ConfigurationInspectorProps['loadNodeDetail'];
  /** Item selected when the workbench mounts, such as one the page history restored. */
  initialSelectedNodeId?: string | null;
  onSelectedNodeIdChange?(nodeId: string | null): void;
  undoDepth: number;
  mutationDisabled: boolean;
  onUndo(): void;
  onResetAll(): void;
  /**
   * The 56px command bar above the workbench: title, file or Tavern task, verdict and actions. A host that frames
   * the workbench draws its own bar instead and opens Checks through `checksRequest`.
   */
  commandBar?(controls: ConfigurationWorkbenchCommandBarControls): ReactNode;
  /** Each new value opens Checks, as the command bar's verdict does: for a host that draws the verdict itself. */
  checksRequest?: number;
  /**
   * What the desktop layout takes its breakpoints from: the viewport on the page, or the workbench's own width
   * inside a host's fixed frame, such as the directory's Preview dock.
   */
  breakpoints?: 'viewport' | 'container';
  /** Where the card comes from, which words the empty canvas. */
  surface?: 'file' | 'tavern';
  /** The desktop workbench from 40rem; on phones the map fills the page and sheets rise over it. */
  layout?: 'desktop' | 'phone';
  /** The phone page's shell registrations: its status line and ⋯ menu. */
  phoneChrome?(controls: ConfigurationWorkbenchPhoneControls): ReactNode;
  /**
   * A hook that hands the Browse rail to the host's top bar toggle, its only open and collapse control. Without one,
   * as in the directory's Preview dock, the rail follows its width alone. Must stay the same function for the
   * component's lifetime.
   */
  useRailToggle?: (control: ConfigurationRailToggle | null) => unknown;
  /** Auto-resolve: in the inspector's Checks note, and over the phone Checks tab, whose Adjustments tab draws Undo and Reset all. */
  checksActions?: ReactNode;
  /** Tavern while its session connects: the phone's empty page says so. */
  tavernConnecting?: boolean;
  /** The file picker's Select JSON file and drop target on the desktop's empty canvas. */
  emptyCanvas?: ConfigurationEmptyCanvasFile;
  /** In Tavern, the page task the empty canvas offers before a character is read. */
  emptyCanvasTask?: ReactNode;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/**
 * The desktop configuration workbench: browse rail, overview map and inspector under the command bar.
 * The map draws the folded overview; selecting an item redraws its neighbourhood, selecting a group opens its list.
 */
export function ConfigurationWorkbench(props: ConfigurationWorkbenchProps) {
  const {
    graph,
    overlay,
    diff,
    hasCard,
    stats,
    initialSelectedNodeId = null,
    onSelectedNodeIdChange,
    commandBar,
    checksRequest = 0,
    breakpoints = 'viewport',
    surface = 'file',
    layout = 'desktop',
    phoneChrome,
    useRailToggle = noRailToggle,
  } = props;
  const phone = layout === 'phone';
  const t = useTranslations(configurationWorkbenchMessages);
  const graphT = useTranslations(localPreviewGraphMessages);
  const explorerT = useTranslations(localPreviewExplorerMessages);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const containerBreakpoints = breakpoints === 'container' && !phone;
  const wideViewport = useConfigurationMediaQuery(WIDE_RAIL_QUERY, true);
  const wideBody = useWidthAtLeast(bodyRef, WIDE_RAIL_WIDTH_REM, containerBreakpoints);
  const wideRail = containerBreakpoints ? wideBody : wideViewport;
  const [railPreference, setRailPreference] = useState<boolean | null>(null);
  const railExpanded = railPreference ?? wideRail;
  const workRef = useRef<HTMLDivElement | null>(null);
  // Folding the rail runs as a view transition, so its snapshots slide and fade instead of the grid re-laying out
  // (and the map refitting) every frame; the attribute scopes the snapshot names to this one change.
  const toggleRail = () => {
    const work = workRef.current;
    work?.setAttribute('data-rail-motion', '');
    const transition = animateGridReflow(() => flushSync(() => setRailPreference(!railExpanded)));
    if (!transition) {
      work?.removeAttribute('data-rail-motion');
      return;
    }
    fork(Effect.ensuring(
      // A skipped view transition rejects `finished`; the rail already changed
      // and the motion marker is removed either way.
      Effect.ignore(portStep(() => transition.finished)),
      Effect.sync(() => work?.removeAttribute('data-rail-motion')),
    ));
  };
  // One collapse control: the top bar's leading toggle opens and collapses the Browse rail.
  useRailToggle(phone ? null : {
    expanded: railExpanded,
    controls: CONFIGURATION_BROWSE_SIDEBAR_ID,
    label: t('rail.toggle'),
    onToggle: toggleRail,
  });
  const [selection, setSelection] = useState<Selection | null>(() => (
    initialSelectedNodeId ? { kind: 'item', id: initialSelectedNodeId } : null
  ));
  const [depth, setDepth] = useState<ConfigurationFocusDepthV1>(2);
  // Before a card the inspector rests on Details; a card read opens Checks, unless an item is already selected.
  const [tab, setTab] = useState<ConfigurationInspectorTab>(initialSelectedNodeId || !hasCard ? 'details' : 'checks');
  const [tabCard, setTabCard] = useState(hasCard);
  if (tabCard !== hasCard) {
    setTabCard(hasCard);
    if (!initialSelectedNodeId) setTab(hasCard ? 'checks' : 'details');
  }
  const [panel, setPanel] = useState<Panel | null>(null);
  /** The group whose members the map draws one by one, from Draw members. */
  const [drawnGroup, setDrawnGroup] = useState<ConfigurationOverviewGroupNodeV1 | null>(null);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [scope, setScope] = useState<ConfigurationSearchScopeFilter>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const [loadedEntries, setLoadedEntries] = useState<ReadonlyMap<string, readonly ConfigurationEntryTitleV1[]>>(() => new Map());
  const [phoneSheet, setPhoneSheet] = useState<'browse' | 'checks' | 'search' | null>(null);
  const [checksTab, setChecksTab] = useState<ConfigurationPhoneChecksTab>('checks');
  const [legendOpen, setLegendOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const focusSearchOnExpand = useRef(false);

  const nodesById = useMemo(() => new Map(graph.nodes.map((node) => [node.nodeId, node] as const)), [graph.nodes]);
  // Offers without a graph node are browsable, but never participate in dependency layout or checks.
  const bundles = useMemo(() => new Map(props.bundles?.map(bundle => [
    localPreviewViewModelNodeId('package', bundle.packageId), bundle,
  ])), [props.bundles]);
  const availableDlcs = useMemo(() => [...bundles.keys()].filter(id => !nodesById.has(id)), [bundles, nodesById]);
  const browseCount = graph.nodes.length + availableDlcs.length;
  const labelOf = useCallback((nodeId: string) => {
    const node = nodesById.get(nodeId);
    const bundle = bundles.get(nodeId);
    if (bundle) return bundle.displayName ?? graphT('injection.name');
    return node ? localPreviewNodeLabelText(node.label, graphT) : nodeId;
  }, [bundles, graphT, nodesById]);
  const isCore = useCallback((nodeId: string) => {
    const node = nodesById.get(nodeId);
    return node !== undefined && configurationItemType(node) === 'core';
  }, [nodesById]);
  const relations = useMemo(() => {
    const requirements = new Map<string, string[]>();
    const dependents = new Map<string, string[]>();
    const conflicts = new Map<string, string[]>();
    // Declared ranges by dependent and requirement; a conflict's either way.
    const ranges = new Map<string, string>();
    const push = (map: Map<string, string[]>, key: string, value: string) => {
      const values = map.get(key);
      if (values === undefined) map.set(key, [value]);
      else values.push(value);
    };
    for (const edge of graph.edges) {
      const range = edgeRange(edge);
      if (range !== null) ranges.set(`${edge.sourceNodeId}\u0000${edge.targetNodeId}`, range);
      if (edge.kind === 'dependency') {
        push(requirements, edge.sourceNodeId, edge.targetNodeId);
        push(dependents, edge.targetNodeId, edge.sourceNodeId);
      } else {
        push(conflicts, edge.sourceNodeId, edge.targetNodeId);
        push(conflicts, edge.targetNodeId, edge.sourceNodeId);
        if (range !== null) ranges.set(`${edge.targetNodeId}\u0000${edge.sourceNodeId}`, range);
      }
    }
    return { requirements, dependents, conflicts, ranges };
  }, [graph.edges]);
  const rangeOf = useCallback((sourceId: string, targetId: string) => (
    relations.ranges.get(`${sourceId}\u0000${targetId}`) ?? null
  ), [relations]);
  const none: readonly string[] = useMemo(() => [], []);
  const requirementsOf = useCallback((id: string) => relations.requirements.get(id) ?? none, [none, relations]);
  const dependentsOf = useCallback((id: string) => relations.dependents.get(id) ?? none, [none, relations]);
  const conflictsOf = useCallback((id: string) => relations.conflicts.get(id) ?? none, [none, relations]);

  const statuses = useMemo(() => configurationItemStatuses(graph), [graph]);
  const overview = useMemo(() => foldConfigurationGraph(graph), [graph]);
  const categories = useMemo(() => configurationCategories(graph, overview, availableDlcs), [availableDlcs, graph, overview]);
  const groupsById = useMemo(() => new Map(
    overview.nodes.filter((node): node is ConfigurationOverviewGroupNodeV1 => node.kind === 'group').map((group) => [group.id, group] as const),
  ), [overview]);
  /** The overview group an item folds into, or null when the overview draws it on its own. */
  const groupOf = useCallback((nodeId: string) => {
    const representative = overview.representativeByNodeId.get(nodeId);
    return representative && representative !== nodeId ? groupsById.get(representative) ?? null : null;
  }, [groupsById, overview.representativeByNodeId]);

  const selectedBundle = selection?.kind === 'item' ? bundles.get(selection.id) : undefined;
  const selectedItem = selection?.kind === 'item' ? nodesById.get(selection.id) ?? null : null;
  const focus = useMemo<ConfigurationOverviewV1 | null>(() => (
    selectedItem ? focusConfigurationGraph(graph, selectedItem.nodeId, depth) : null
  ), [depth, graph, selectedItem]);
  // Drawing a group's members pins them, so the overview draws each in place of the group's stack.
  const drawnOverview = useMemo(() => (
    drawnGroup ? foldConfigurationGraph(graph, { pinnedNodeIds: drawnGroup.memberNodeIds }) : null
  ), [drawnGroup, graph]);
  const displayed = focus ?? drawnOverview ?? overview;
  const toggleGroupMembers = useCallback((group: ConfigurationOverviewGroupNodeV1) => {
    setDrawnGroup((current) => (current?.id === group.id ? null : group));
  }, []);
  const selectedGroup = selection?.kind === 'group' ? groupsById.get(selection.id) ?? selection.group : null;
  const selectedMissing = selection?.kind === 'missing' ? selection.missing : null;
  const selectedNodeId = selection?.kind === 'item' && (selectedBundle || selectedItem) ? selection.id : null;
  useEffect(() => {
    onSelectedNodeIdChange?.(selectedNodeId);
  }, [onSelectedNodeIdChange, selectedNodeId]);

  const groupTitle = useCallback((group: ConfigurationOverviewGroupNodeV1) => (
    configurationGroupTitle(group, labelOf, isCore, t)
  ), [isCore, labelOf, t]);

  const entries = useMemo(() => {
    const merged = new Map(configurationEntryTitlesFromDiff(diff));
    for (const [nodeId, list] of loadedEntries) merged.set(nodeId, list);
    return merged;
  }, [diff, loadedEntries]);
  const searchIndex = useMemo(() => createConfigurationSearchIndex({
    graph,
    overview,
    availableDlcs: new Map(availableDlcs.map(id => [id, labelOf(id)])),
    itemTitle: (node) => labelOf(node.nodeId),
    groupTitle,
    entries,
  }), [availableDlcs, entries, graph, groupTitle, labelOf, overview]);
  const searchResult = useMemo(() => searchConfiguration(searchIndex, query), [query, searchIndex]);
  const visibleHits = useMemo(() => configurationVisibleHits(searchResult, scope), [scope, searchResult]);
  const resultsShown = hasCard && searchOpen && query.trim().length > 0;
  const activeHit = visibleHits[Math.min(activeIndex, visibleHits.length - 1)] ?? null;

  // Entry titles join the search index as each item's details load.
  const { loadNodeDetail } = props;
  const recordingLoadNodeDetail = useCallback<ConfigurationInspectorProps['loadNodeDetail']>((request, options) => (
    runPromise(Effect.map(awaitPort(loadNodeDetail(request, options)), (node: LocalPreviewInteractionNodeV1) => {
      if (!options.signal.aborted) {
        setLoadedEntries((current) => new Map(current).set(node.nodeId, node.entries.map((entry) => ({
          entryId: entry.entryId,
          kind: entry.kind,
          title: entryTitle(entry),
        }))));
      }
      return node;
    }))
  ), [loadNodeDetail]);

  const selectItem = useCallback((nodeId: string, entryId?: string) => {
    if (!nodesById.has(nodeId) && !bundles.has(nodeId)) return;
    setSelection({ kind: 'item', id: nodeId, entryId });
    setTab('details');
    setPanel(null);
    setPhoneSheet(null);
  }, [bundles, nodesById]);
  // The desktop opens a group's list beside its breakdown; a phone shows the breakdown, whose Open list opens it.
  const selectGroup = useCallback((group: ConfigurationOverviewGroupNodeV1) => {
    setSelection({ kind: 'group', id: group.id, group });
    setTab('details');
    setPanel(phone ? null : { kind: 'group', id: group.id, group });
    setPhoneSheet(null);
  }, [phone]);
  const selectMapNode = useCallback((id: string) => {
    const node = displayed.nodes.find((candidate) => candidate.id === id) as ConfigurationOverviewNodeV1 | undefined;
    if (!node) return;
    if (node.kind === 'item') selectItem(node.id);
    else if (node.kind === 'group') selectGroup(node);
    else {
      setSelection({ kind: 'missing', id: node.id, missing: node });
      setTab('details');
      setPanel(null);
      setPhoneSheet(null);
    }
  }, [displayed.nodes, selectGroup, selectItem]);
  const toOverview = useCallback(() => {
    setSelection(null);
    setPanel(null);
    setDrawnGroup(null);
  }, []);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setActiveIndex(0);
  }, []);
  const pickHit = useCallback((hit: ConfigurationSearchHitV1) => {
    closeSearch();
    searchRef.current?.blur();
    if (hit.scope === 'group') {
      const group = groupsById.get(hit.targetId);
      if (group) selectGroup(group);
      return;
    }
    selectItem(hit.targetId);
  }, [closeSearch, groupsById, selectGroup, selectItem]);
  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeSearch();
      event.currentTarget.blur();
      return;
    }
    if (!resultsShown) {
      if (event.key === 'ArrowDown' && query.trim().length > 0) setSearchOpen(true);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((index) => (visibleHits.length === 0 ? 0 : (index + step + visibleHits.length) % visibleHits.length));
    } else if (event.key === 'Enter' && activeHit) {
      event.preventDefault();
      pickHit(activeHit);
    }
  };

  const focusSearch = useCallback(() => {
    if (phone) {
      setPhoneSheet('search');
      return;
    }
    if (!railExpanded) {
      focusSearchOnExpand.current = true;
      setRailPreference(true);
      return;
    }
    searchRef.current?.focus();
  }, [phone, railExpanded]);
  useEffect(() => {
    if (!railExpanded || !focusSearchOnExpand.current) return;
    focusSearchOnExpand.current = false;
    searchRef.current?.focus();
  }, [railExpanded]);
  // "/" focuses the search field from anywhere on the page but a text field.
  useEffect(() => {
    if (!hasCard) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target)) return;
      event.preventDefault();
      focusSearch();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [focusSearch, hasCard]);

  const describeHit = useCallback((hit: ConfigurationSearchHitV1) => {
    if (hit.scope === 'group') {
      const group = groupsById.get(hit.targetId);
      return {
        end: t('search.groupEnd'),
        sub: group ? `${configurationGroupFacts(group, t)} · ${t('search.openToList')}` : t('search.groupHit'),
        status: group && group.counts.mixed > 0 ? 'warning' as const : 'ok' as const,
      };
    }
    const node = nodesById.get(hit.targetId);
    if (hit.scope === 'entry') {
      return { end: entryKindLabel(hit.kind ?? '', explorerT), sub: t('search.entryHit', { item: labelOf(hit.targetId) }) };
    }
    if (!node) return { end: '', sub: t('bundle.title'), status: 'inactive' as const };
    const status = statuses.get(node.nodeId) ?? 'ok';
    const representative = overview.representativeByNodeId.get(node.nodeId);
    const group = representative && representative !== node.nodeId ? groupsById.get(representative) : undefined;
    const publisher = configurationPublisherKey(node);
    const dependents = dependentsOf(node.nodeId).length;
    // "MOD · publisher · Conflict · used by 37", or "… · in “36 MODs build on …”" for a grouped item; only the
    // status takes its tone.
    const parts: ReactNode[] = [
      configurationTypeText(configurationItemType(node), t),
      ...(publisher ? [configurationPublisherText(publisher, node.publisherName, t)] : []),
      ...(status === 'ok' ? [] : [(
        <span data-tone={status} key="status">
          {configurationItemStatusText(node, status, graphT, t, configurationMissingTarget(graph, node.nodeId))}
        </span>
      )]),
      // A phone row names a group by its size: "in a group of 36".
      ...(group
        ? [phone ? t('phone.search.inGroup', { count: group.memberNodeIds.length }) : t('search.inGroup', { group: groupTitle(group) })]
        : dependents > 0 ? [t('node.usedBy', { count: dependents })] : []),
    ];
    return {
      end: configurationItemVersion(node) ?? '',
      sub: <>{parts.flatMap((part, index) => (index === 0 ? [part] : [' · ', part]))}</>,
      status,
    };
  }, [dependentsOf, explorerT, graph, graphT, groupTitle, groupsById, labelOf, nodesById, overview.representativeByNodeId, phone, statuses, t]);

  const itemRow = useCallback((nodeId: string): ConfigurationListRow | null => {
    const node = nodesById.get(nodeId);
    const bundle = bundles.get(nodeId);
    if (!node && !bundle) return null;
    const type = node ? configurationItemType(node) : 'dlc';
    const publisher = configurationPublisherKey(node ?? 'dlc');
    const status = statuses.get(nodeId) ?? 'inactive';
    return {
      id: nodeId,
      name: labelOf(nodeId),
      by: publisher ? configurationPublisherName(publisher, node?.publisherName ?? null, t) : configurationTypeText(type, t),
      status,
      type,
      builtin: !!bundle,
      end: bundle && !bundle.installed ? t('bundle.absent')
        : bundle ? t('adjustments.entries', { count: bundle.entries.length })
          : node ? listRowEnd(node, status) : '',
      hasUpdate: !!node?.availableUpdateVersion,
      publisherKey: publisher,
      removing: node && configurationItemRemoving(node, status),
    };
  }, [bundles, labelOf, nodesById, statuses, t]);
  const listView = useMemo(() => {
    if (panel === null) return null;
    if (panel.kind === 'group') {
      const group = groupsById.get(panel.id) ?? panel.group;
      return {
        title: configurationGroupName(group, t),
        rows: group.memberNodeIds.map(itemRow).filter((row): row is ConfigurationListRow => row !== null),
        groups: false,
      };
    }
    if (panel.id === 'requirement') {
      return {
        title: t('category.requirement'),
        rows: [...groupsById.values()].map((group): ConfigurationListRow => ({
          id: group.id,
          name: groupTitle(group),
          by: '',
          status: group.counts.mixed > 0 ? 'warning' : 'ok',
          type: 'group',
          end: String(group.memberNodeIds.length),
          hasUpdate: group.counts.updates > 0,
          publisherKey: null,
        })),
        groups: true,
      };
    }
    const category = [...categories.needsYou, ...categories.byType, ...categories.groupedBy].find(({ id }) => id === panel.id);
    return {
      title: t(`category.${panel.id}`),
      rows: (category?.nodeIds ?? []).map(itemRow).filter((row): row is ConfigurationListRow => row !== null),
      groups: false,
    };
  }, [categories, groupTitle, groupsById, itemRow, panel, t]);
  const publisherOptions = useMemo(() => {
    if (!listView || listView.groups) return [];
    // A publisher's rows all name them the same way, so the first row's name labels the option.
    const labels = new Map<string, string>();
    for (const { by, publisherKey } of listView.rows) {
      if (publisherKey !== null && !labels.has(publisherKey)) labels.set(publisherKey, by);
    }
    return [...labels].map(([key, label]) => ({ key, label }))
      .sort((left, right) => publisherLabelCollator.compare(left.label, right.label));
  }, [listView]);

  // Emphasis on the overview: the open list's items, or what the open tab is about.
  const highlightIds = useMemo<ReadonlySet<string> | null>(() => {
    const representatives = (ids: readonly string[]) => new Set(ids.map((id) => displayed.representativeByNodeId.get(id) ?? id));
    if (focus) return null;
    if (panel?.kind === 'category') {
      if (panel.id === 'requirement') return new Set(groupsById.keys());
      const category = [...categories.needsYou, ...categories.byType, ...categories.groupedBy].find(({ id }) => id === panel.id);
      return representatives(category?.nodeIds ?? []);
    }
    if (panel?.kind === 'group' || selection !== null) return null;
    if (tab === 'checks') {
      const ids = representatives(categories.needsYou[0]?.nodeIds ?? []);
      for (const node of displayed.nodes) if (node.kind === 'missing') ids.add(node.id);
      return ids.size > 0 ? ids : null;
    }
    if (tab === 'adjustments') {
      const ids = representatives(categories.needsYou[1]?.nodeIds ?? []);
      return ids.size > 0 ? ids : null;
    }
    return null;
  }, [categories, displayed, focus, groupsById, panel, selection, tab]);

  const { applySwitchAction, setPackageIntent, poolNotice } = props;
  const runConflictAction = useCallback((action: LocalPreviewConflictNodeAction): Promise<boolean> => (
    setPackageIntent(action.packageId, action.kind === 'remove-package' ? { operation: 'remove' } : { operation: 'clear' })
  ), [setPackageIntent]);

  const inspectorSelection: ConfigurationInspectorSelection = selectedBundle && selectedNodeId
    ? { kind: 'bundle', bundle: selectedBundle, node: selectedItem, title: labelOf(selectedNodeId) }
    : selectedItem
    ? { kind: 'item', node: selectedItem, entryId: selection?.kind === 'item' ? selection.entryId : undefined }
    : selectedGroup ? { kind: 'group', group: selectedGroup }
      : selectedMissing ? { kind: 'missing', missing: selectedMissing } : null;
  const mapSelectedId = selectedItem?.nodeId ?? selectedGroup?.id ?? selectedMissing?.id ?? null;
  const openChecks = useCallback(() => {
    setTab('checks');
    setSelection(null);
    setPanel(null);
    setChecksTab('checks');
    setPhoneSheet('checks');
  }, []);
  // A host's own verdict asks for Checks by changing the request.
  const [seenChecksRequest, setSeenChecksRequest] = useState(checksRequest);
  if (seenChecksRequest !== checksRequest) {
    setSeenChecksRequest(checksRequest);
    openChecks();
  }
  // The phone's Fit view lives in the shell's float slot; each request fits the map again.
  const [fitRequest, setFitRequest] = useState(0);
  const fitView = useCallback(() => setFitRequest((count) => count + 1), []);
  const phoneSheetOpen = phoneSheet !== null || panel !== null || selection !== null;
  const phoneSearch = useMemo<ConfigurationPhoneSearch | null>(() => (phone && phoneSheet === 'search' ? {
    label: t('search.label'),
    placeholder: t('search.placeholder'),
    value: query,
    onValueChange: (value) => {
      setQuery(value);
      setSearchOpen(true);
      setActiveIndex(0);
    },
    onCancel: () => {
      setSearchOpen(false);
      setActiveIndex(0);
      setPhoneSheet(null);
    },
  } : null), [phone, phoneSheet, query, t]);
  const phoneControls = useMemo<ConfigurationWorkbenchPhoneControls>(() => ({
    openChecks,
    legendOpen,
    setLegendOpen,
    search: phoneSearch,
    fitView: hasCard && !phoneSheetOpen ? fitView : null,
  }), [fitView, hasCard, legendOpen, openChecks, phoneSearch, phoneSheetOpen]);

  const searchField = (
    <div className={styles.searchAnchor}>
      <ConfigurationSearchField
        activeDescendant={activeHit ? configurationHitId(activeHit) : null}
        inputRef={searchRef}
        onClose={closeSearch}
        onKeyDown={onSearchKeyDown}
        onOpen={() => setSearchOpen(true)}
        onQueryChange={(value) => {
          setQuery(value);
          setSearchOpen(true);
          setActiveIndex(0);
        }}
        open={resultsShown}
        query={query}
      />
    </div>
  );

  const categoryList = listView ? (
    <ConfigurationCategoryList
      key={panel?.id}
      leading={phone && panel?.kind === 'category' ? (
        <ConfigurationPhoneBack onBack={() => {
          setPanel(null);
          setPhoneSheet('browse');
        }} />
      ) : null}
      onClose={() => setPanel(null)}
      onSelect={(id) => {
        if (!listView.groups) return selectItem(id);
        const group = groupsById.get(id);
        if (group) selectGroup(group);
      }}
      publishers={publisherOptions}
      rows={listView.rows}
      selectedId={mapSelectedId}
      title={listView.title}
      filterPlaceholder={!phone ? undefined : panel?.kind === 'category'
        ? t(`phone.filter.${panel.id}`, { count: listView.rows.length })
        : t('phone.filter.group', { title: listView.title })}
      variant={phone ? 'sheet' : 'overlay'}
    />
  ) : null;

  if (phone) {
    const activeSheet: ConfigurationPhoneSheet | null = phoneSheet ?? (listView ? 'category' : inspectorSelection ? 'item' : null);
    const closePhoneSheet = () => {
      if (phoneSheet !== null) {
        if (phoneSheet === 'search') closeSearch();
        setPhoneSheet(null);
      } else if (listView) setPanel(null);
      else toOverview();
    };
    const itemTitle = selectedNodeId ? labelOf(selectedNodeId)
      : selectedGroup ? groupTitle(selectedGroup)
        : selectedMissing ? selectedMissing.targetOwnerId : null;
    return (
      <>
        {phoneChrome?.(phoneControls)}
        <ConfigurationPhone
          poolNotice={poolNotice}
          browse={hasCard ? (
            <ConfigurationCategoryTiles
              categories={categories}
              onOpenCategory={(id) => {
                setPanel({ kind: 'category', id });
                setSelection(null);
                setPhoneSheet(null);
              }}
            />
          ) : null}
          category={categoryList}
          checks={{
            count: configurationChecksSummary(graph, overlay).toResolve || overlay.items.length,
            adjustments: diff.summary.changedNodes,
            actions: props.checksActions,
            adjustmentActions: (
              <>
                <Button disabled={props.mutationDisabled || props.undoDepth === 0} onClick={props.onUndo} size="sm" type="button" variant="ghost">
                  {props.undoDepth > 0 ? t('adjustments.undo', { count: props.undoDepth }) : t('adjustments.undoNone')}
                </Button>
                <Button disabled={props.mutationDisabled || props.undoDepth === 0} onClick={props.onResetAll} size="sm" type="button" variant="ghost">
                  {t('adjustments.reset')}
                </Button>
              </>
            ),
            checks: (
              <ConfigurationChecksPane
                dependentsOf={dependentsOf}
                graph={graph}
                labelOf={labelOf}
                onSelectItem={selectItem}
                overlay={overlay}
                runConflictAction={runConflictAction}
                statuses={statuses}
                variant="sheet"
              />
            ),
            diff: <div className={styles.pane}><ConfigurationDiffList diff={diff} variant="compact" /></div>,
          }}
          checksTab={checksTab}
          connecting={props.tavernConnecting}
          hasCard={hasCard}
          item={itemTitle !== null ? {
            title: itemTitle,
            identity: inspectorSelection?.kind === 'item' || inspectorSelection?.kind === 'bundle'
              ? configurationItemSheetIdentity(inspectorSelection, t) : undefined,
            details: (
              <ConfigurationDetails
                applyPackageContentAction={props.applyPackageContentAction}
                applySwitchAction={applySwitchAction}
                checking={props.checking}
                mutationDisabled={props.mutationDisabled}
                conflictsOf={conflictsOf}
                dependentsOf={dependentsOf}
                graph={graph}
                hasCard={hasCard}
                isCore={isCore}
                labelOf={labelOf}
                loadEntryContentDetail={props.loadEntryContentDetail}
                loadNodeDetail={recordingLoadNodeDetail}
                restoreReplacementTargets={props.restoreReplacementTargets}
                drawnGroupId={drawnGroup?.id ?? null}
                onOpenGroupList={(groupId) => {
                  const group = groupsById.get(groupId) ?? selectedGroup;
                  if (group) setPanel({ kind: 'group', id: group.id, group });
                }}
                onSelectItem={selectItem}
                onToggleGroupMembers={toggleGroupMembers}
                groupOf={groupOf}
                onSelectGroup={selectGroup}
                overlay={overlay}
                rangeOf={rangeOf}
                requirementsOf={requirementsOf}
                revision={props.revision}
                selection={inspectorSelection}
                setPackageIntent={setPackageIntent}
                statuses={statuses}
              />
            ),
          } : null}
          itemCount={browseCount}
          map={(
            <ConfigurationMap
              focus={selectedItem && focus ? {
                name: labelOf(selectedItem.nodeId),
                depth,
                shown: focus.itemCount,
                total: overview.itemCount,
                onBack: toOverview,
                onDepthChange: setDepth,
              } : null}
              // The phone overview draws every card at full strength; only a selection dims what it does not touch.
              highlightIds={null}
              isCore={isCore}
              labelOf={labelOf}
              legendOpen={legendOpen}
              onLegendOpenChange={setLegendOpen}
              onSelect={selectMapNode}
              overview={displayed}
              fitRequest={fitRequest}
              selectedId={mapSelectedId}
              variant="phone"
            />
          )}
          onChecksTabChange={setChecksTab}
          onCloseSheet={closePhoneSheet}
          onOpenBrowse={() => setPhoneSheet('browse')}
          onOpenSearch={() => setPhoneSheet('search')}
          search={{
            results: query.trim().length > 0 ? (
              <ConfigurationSearchResults
                activeIndex={Math.min(activeIndex, Math.max(0, visibleHits.length - 1))}
                describe={describeHit}
                onPick={pickHit}
                onScopeChange={(next) => {
                  setScope(next);
                  setActiveIndex(0);
                }}
                result={searchResult}
                scope={scope}
                variant="phone"
              />
            ) : <p className={styles.placeholder}>{t('phone.searchHint')}</p>,
          }}
          sheet={activeSheet}
          surface={surface}
        />
      </>
    );
  }

  return (
    <div className={styles.body} data-breakpoints={containerBreakpoints ? 'container' : undefined} ref={bodyRef}>
      {commandBar?.({ openChecks })}
      {poolNotice}
      <div className={styles.work} data-rail={railExpanded ? 'expanded' : 'collapsed'} ref={workRef}>
        <ConfigurationBrowseRail
          categories={hasCard ? categories : null}
          expanded={railExpanded}
          itemCount={browseCount}
          onOpenCategory={(id) => {
            setPanel((current) => (current?.kind === 'category' && current.id === id ? null : { kind: 'category', id }));
            setSelection(null);
          }}
          onSearch={focusSearch}
          openCategoryId={panel?.kind === 'category' ? panel.id : null}
          searchField={searchField}
          surface={surface}
        />
        {hasCard ? (
          <ConfigurationMap
            focus={selectedItem && focus ? {
              name: labelOf(selectedItem.nodeId),
              depth,
              shown: focus.itemCount,
              total: overview.itemCount,
              onBack: toOverview,
              onDepthChange: setDepth,
            } : null}
            highlightIds={highlightIds}
            isCore={isCore}
            labelOf={labelOf}
            onSelect={selectMapNode}
            overview={displayed}
            selectedId={mapSelectedId}
            stats={stats}
          >
            {categoryList}
          </ConfigurationMap>
        ) : (
          <section aria-labelledby="configuration-map-title" className={cn(styles.panel, styles.map)}>
            <div className={styles.head}>
              <h2 className={styles.crumbs} id="configuration-map-title">{t('map.dependencies')}</h2>
              <span className={styles.head__meta}>{t('map.metaWhole', { items: 0 })}</span>
            </div>
            {stats && stats.length > 0 ? (
              <dl className={styles.stats}>
                {stats.map((stat) => (
                  <div data-empty={(stat.empty ?? stat.value === '0') || undefined} key={stat.id}><dt>{stat.label}</dt><dd>{stat.value}</dd></div>
                ))}
              </dl>
            ) : null}
            <EmptyCanvas file={props.emptyCanvas} surface={surface} task={props.emptyCanvasTask} />
          </section>
        )}
        <ConfigurationInspector
          applyPackageContentAction={props.applyPackageContentAction}
          applySwitchAction={applySwitchAction}
          checking={props.checking}
          conflictsOf={conflictsOf}
          dependentsOf={dependentsOf}
          diff={diff}
          graph={graph}
          groupOf={groupOf}
          hasCard={hasCard}
          isCore={isCore}
          labelOf={labelOf}
          loadEntryContentDetail={props.loadEntryContentDetail}
          loadNodeDetail={recordingLoadNodeDetail}
          restoreReplacementTargets={props.restoreReplacementTargets}
          drawnGroupId={drawnGroup?.id ?? null}
          mutationDisabled={props.mutationDisabled}
          onOpenGroupList={(groupId) => {
            const group = groupsById.get(groupId) ?? selectedGroup;
            if (group) setPanel({ kind: 'group', id: group.id, group });
          }}
          onResetAll={props.onResetAll}
          onSelectGroup={selectGroup}
          onSelectItem={selectItem}
          onToggleGroupMembers={toggleGroupMembers}
          onTabChange={setTab}
          onUndo={props.onUndo}
          overlay={overlay}
          rangeOf={rangeOf}
          requirementsOf={requirementsOf}
          revision={props.revision}
          runConflictAction={runConflictAction}
          selection={inspectorSelection}
          setPackageIntent={setPackageIntent}
          statuses={statuses}
          surface={surface}
          tab={tab}
          checksAction={props.checksActions}
          undoDepth={props.undoDepth}
        />
        {resultsShown ? (
          <div className={styles.resultsLayer} data-rail={railExpanded ? 'expanded' : 'collapsed'}>
            <ConfigurationSearchResults
              activeIndex={Math.min(activeIndex, Math.max(0, visibleHits.length - 1))}
              describe={describeHit}
              onPick={pickHit}
              onScopeChange={(next) => {
                setScope(next);
                setActiveIndex(0);
              }}
              result={searchResult}
              scope={scope}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
