'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewExplorerMessages } from '@daoyuan/previewer/ui/explorer-messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';

import { cn } from '@daoyuan/ui/cn';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

import {
  configurationCategories,
  configurationEntryTitlesFromDiff,
  configurationItemStatuses,
  configurationItemType,
  configurationPublisherKey,
  createConfigurationSearchIndex,
  focusConfigurationGraph,
  foldConfigurationGraph,
  searchConfiguration,
  type ConfigurationCategoryIdV1,
  type ConfigurationEntryTitleV1,
  type ConfigurationFocusDepthV1,
  type ConfigurationOverviewGroupNodeV1,
  type ConfigurationOverviewMissingNodeV1,
  type ConfigurationOverviewNodeV1,
  type ConfigurationOverviewV1,
  type ConfigurationSearchHitV1,
  type LocalPreviewDiagnosticOverlayViewModelV1,
  type LocalPreviewGraphViewModelV1,
  type LocalPreviewInteractionNodeV1,
  type LocalPreviewUnifiedDiffViewModelV1,
} from '@daoyuan/previewer/view-model';

import type { LocalPreviewConflictNodeAction } from './conflict-action';
import { entryKindLabel, entryTitle } from './entry-presentation';
import { localPreviewNodeLabelText } from './node-label-text';
import {
  ConfigurationBrowseRail,
  ConfigurationCategoryTiles,
  ConfigurationSearchField,
  ConfigurationSearchResults,
  configurationHitId,
  configurationVisibleHits,
  type ConfigurationSearchScopeFilter,
} from './configuration/ConfigurationBrowseRail';
import { ConfigurationCategoryList, type ConfigurationListRow } from './configuration/ConfigurationCategoryList';
import {
  ConfigurationChecksPane,
  ConfigurationDetails,
  ConfigurationInspector,
  type ConfigurationInspectorProps,
  type ConfigurationInspectorSelection,
  type ConfigurationInspectorTab,
} from './configuration/ConfigurationInspector';
import { ConfigurationMap, type ConfigurationMapStat } from './configuration/ConfigurationMap';

export { ConfigurationCommandBar } from './configuration/ConfigurationCommandBar';
import {
  ConfigurationPhone,
  ConfigurationPhoneBack,
  type ConfigurationPhoneChecksTab,
  type ConfigurationPhoneSheet,
} from './configuration/ConfigurationPhone';
import { LocalPreviewUnifiedDiff } from './LocalPreviewUnifiedDiff';
import {
  configurationGroupName,
  configurationGroupTitle,
  configurationItemStatusText,
  configurationItemVersion,
  configurationPublisherText,
  configurationTypeText,
} from './configuration/configuration-text';
import styles from './configuration/configuration.module.css';

/** The rail lists categories with labels from 90rem (1440px); below it collapses to icons with counts. */
const WIDE_RAIL_QUERY = '(min-width: 90rem)';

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

type Selection =
  | Readonly<{ kind: 'item'; id: string }>
  | Readonly<{ kind: 'group'; id: string; group: ConfigurationOverviewGroupNodeV1 }>
  | Readonly<{ kind: 'missing'; id: string; missing: ConfigurationOverviewMissingNodeV1 }>;

type Panel =
  | Readonly<{ kind: 'category'; id: ConfigurationCategoryIdV1 }>
  | Readonly<{ kind: 'group'; id: string; group: ConfigurationOverviewGroupNodeV1 }>;

export type ConfigurationWorkbenchCommandBarControls = Readonly<{
  /** Show the Checks tab over the whole card. */
  openChecks(): void;
}>;

/** What the phone page's shell registrations (status line and ⋯ menu) can do on the workbench. */
export type ConfigurationWorkbenchPhoneControls = ConfigurationWorkbenchCommandBarControls & Readonly<{
  legendOpen: boolean;
  setLegendOpen(open: boolean): void;
}>;

type DetailProps = Pick<
  ConfigurationInspectorProps,
  | 'applyPackageContentAction'
  | 'applySwitchAction'
  | 'checking'
  | 'loadEntryContentDetail'
  | 'revision'
  | 'setPackageIntent'
>;

export interface ConfigurationWorkbenchProps extends DetailProps {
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
  /** The 56px command bar above the workbench: title, file or Tavern task, verdict and actions. */
  commandBar(controls: ConfigurationWorkbenchCommandBarControls): ReactNode;
  /** Where the card comes from, which words the empty canvas. */
  surface?: 'file' | 'tavern';
  /** The desktop workbench from 40rem; on phones the map fills the page and sheets rise over it. */
  layout?: 'desktop' | 'phone';
  /** The phone page's shell registrations: its status line and ⋯ menu. */
  phoneChrome?(controls: ConfigurationWorkbenchPhoneControls): ReactNode;
  /** Auto-resolve, Undo and Reset all, in the phone Checks sheet's header. */
  checksActions?: ReactNode;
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
    surface = 'file',
    layout = 'desktop',
    phoneChrome,
  } = props;
  const phone = layout === 'phone';
  const t = useTranslations(configurationWorkbenchMessages);
  const graphT = useTranslations(localPreviewGraphMessages);
  const explorerT = useTranslations(localPreviewExplorerMessages);
  const wideRail = useConfigurationMediaQuery(WIDE_RAIL_QUERY, true);
  const [railPreference, setRailPreference] = useState<boolean | null>(null);
  const railExpanded = railPreference ?? wideRail;
  const [selection, setSelection] = useState<Selection | null>(() => (
    initialSelectedNodeId ? { kind: 'item', id: initialSelectedNodeId } : null
  ));
  const [depth, setDepth] = useState<ConfigurationFocusDepthV1>(2);
  const [tab, setTab] = useState<ConfigurationInspectorTab>(initialSelectedNodeId ? 'details' : 'checks');
  const [panel, setPanel] = useState<Panel | null>(null);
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
  const labelOf = useCallback((nodeId: string) => {
    const node = nodesById.get(nodeId);
    return node ? localPreviewNodeLabelText(node.label, graphT) : nodeId;
  }, [graphT, nodesById]);
  const isCore = useCallback((nodeId: string) => {
    const node = nodesById.get(nodeId);
    return node !== undefined && configurationItemType(node) === 'core';
  }, [nodesById]);
  const relations = useMemo(() => {
    const requirements = new Map<string, string[]>();
    const dependents = new Map<string, string[]>();
    const conflicts = new Map<string, string[]>();
    const push = (map: Map<string, string[]>, key: string, value: string) => map.set(key, [...(map.get(key) ?? []), value]);
    for (const edge of graph.edges) {
      if (edge.kind === 'dependency') {
        push(requirements, edge.sourceNodeId, edge.targetNodeId);
        push(dependents, edge.targetNodeId, edge.sourceNodeId);
      } else {
        push(conflicts, edge.sourceNodeId, edge.targetNodeId);
        push(conflicts, edge.targetNodeId, edge.sourceNodeId);
      }
    }
    return { requirements, dependents, conflicts };
  }, [graph.edges]);
  const none: readonly string[] = useMemo(() => [], []);
  const requirementsOf = useCallback((id: string) => relations.requirements.get(id) ?? none, [none, relations]);
  const dependentsOf = useCallback((id: string) => relations.dependents.get(id) ?? none, [none, relations]);
  const conflictsOf = useCallback((id: string) => relations.conflicts.get(id) ?? none, [none, relations]);

  const statuses = useMemo(() => configurationItemStatuses(graph), [graph]);
  const overview = useMemo(() => foldConfigurationGraph(graph), [graph]);
  const categories = useMemo(() => configurationCategories(graph, overview), [graph, overview]);
  const groupsById = useMemo(() => new Map(
    overview.nodes.filter((node): node is ConfigurationOverviewGroupNodeV1 => node.kind === 'group').map((group) => [group.id, group] as const),
  ), [overview]);

  // A selection that left the graph reads as none.
  const selectedItem = selection?.kind === 'item' ? nodesById.get(selection.id) ?? null : null;
  const focus = useMemo<ConfigurationOverviewV1 | null>(() => (
    selectedItem ? focusConfigurationGraph(graph, selectedItem.nodeId, depth) : null
  ), [depth, graph, selectedItem]);
  const displayed = focus ?? overview;
  const selectedGroup = selection?.kind === 'group' ? groupsById.get(selection.id) ?? selection.group : null;
  const selectedMissing = selection?.kind === 'missing' ? selection.missing : null;
  const selectedNodeId = selectedItem?.nodeId ?? null;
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
    itemTitle: (node) => localPreviewNodeLabelText(node.label, graphT),
    groupTitle,
    entries,
  }), [entries, graph, graphT, groupTitle, overview]);
  const searchResult = useMemo(() => searchConfiguration(searchIndex, query), [query, searchIndex]);
  const visibleHits = useMemo(() => configurationVisibleHits(searchResult, scope), [scope, searchResult]);
  const resultsShown = hasCard && searchOpen && query.trim().length > 0;
  const activeHit = visibleHits[Math.min(activeIndex, visibleHits.length - 1)] ?? null;

  // Entry titles join the search index as each item's details load.
  const { loadNodeDetail } = props;
  const recordingLoadNodeDetail = useCallback<ConfigurationInspectorProps['loadNodeDetail']>((request, options) => (
    loadNodeDetail(request, options).then((node: LocalPreviewInteractionNodeV1) => {
      if (!options.signal.aborted) {
        setLoadedEntries((current) => new Map(current).set(node.nodeId, node.entries.map((entry) => ({
          entryId: entry.entryId,
          kind: entry.kind,
          title: entryTitle(entry),
        }))));
      }
      return node;
    })
  ), [loadNodeDetail]);

  const selectItem = useCallback((nodeId: string) => {
    if (!nodesById.has(nodeId)) return;
    setSelection({ kind: 'item', id: nodeId });
    setTab('details');
    setPanel(null);
    setPhoneSheet(null);
  }, [nodesById]);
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
  // The phone's search sheet takes the keyboard as it rises.
  useEffect(() => {
    if (!phone || phoneSheet !== 'search') return;
    const frame = requestAnimationFrame(() => searchRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [phone, phoneSheet]);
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
    if (hit.scope === 'group') return { end: t('group.tag'), sub: t('search.groupHit') };
    const node = nodesById.get(hit.targetId);
    if (hit.scope === 'entry') {
      return { end: entryKindLabel(hit.kind ?? '', explorerT), sub: t('search.entryHit', { item: labelOf(hit.targetId) }) };
    }
    if (!node) return { end: '', sub: '' };
    const status = statuses.get(node.nodeId) ?? 'ok';
    const representative = overview.representativeByNodeId.get(node.nodeId);
    const group = representative && representative !== node.nodeId ? groupsById.get(representative) : undefined;
    const publisher = configurationPublisherKey(node);
    const parts = [
      configurationTypeText(configurationItemType(node), t),
      ...(publisher ? [configurationPublisherText(publisher, t)] : []),
      configurationItemStatusText(node, status, graphT, t),
      ...(group ? [t('search.inGroup', { group: groupTitle(group) })] : []),
    ];
    return {
      end: configurationItemVersion(node) ?? '',
      sub: <span data-tone={status}>{parts.join(' · ')}</span>,
    };
  }, [explorerT, graphT, groupTitle, groupsById, labelOf, nodesById, overview.representativeByNodeId, statuses, t]);

  const itemRow = useCallback((nodeId: string): ConfigurationListRow | null => {
    const node = nodesById.get(nodeId);
    if (!node) return null;
    const type = configurationItemType(node);
    const publisher = configurationPublisherKey(node);
    return {
      id: nodeId,
      name: labelOf(nodeId),
      by: publisher ? configurationPublisherText(publisher, t) : configurationTypeText(type, t),
      status: statuses.get(nodeId) ?? 'ok',
      type,
      end: configurationItemVersion(node) ?? '',
      hasUpdate: node.availableUpdateVersion !== null,
      publisherKey: publisher,
    };
  }, [labelOf, nodesById, statuses, t]);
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
    const keys = new Set(listView.rows.map(({ publisherKey }) => publisherKey).filter((key): key is string => key !== null));
    return [...keys].map((key) => ({ key, label: configurationPublisherText(key, t) }))
      .sort((left, right) => left.label.localeCompare(right.label));
  }, [listView, t]);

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

  const { applySwitchAction, setPackageIntent } = props;
  const runConflictAction = useCallback((action: LocalPreviewConflictNodeAction): Promise<boolean> => {
    if (action.kind === 'deactivate-component') {
      return applySwitchAction({
        kind: 'set-owner-activation',
        target: { kind: 'component', id: action.componentId },
        enabled: false,
      });
    }
    return setPackageIntent(action.packageId, action.kind === 'remove-package' ? { operation: 'remove' } : { operation: 'clear' });
  }, [applySwitchAction, setPackageIntent]);

  const inspectorSelection: ConfigurationInspectorSelection = selectedItem
    ? { kind: 'item', node: selectedItem }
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
  const phoneControls = useMemo<ConfigurationWorkbenchPhoneControls>(() => ({
    openChecks,
    legendOpen,
    setLegendOpen,
  }), [legendOpen, openChecks]);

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

  if (phone) {
    const blocked = overlay.items.filter(({ severity }) => severity === 'blocked').length;
    const activeSheet: ConfigurationPhoneSheet | null = phoneSheet ?? (listView ? 'category' : inspectorSelection ? 'item' : null);
    const closePhoneSheet = () => {
      if (phoneSheet !== null) {
        if (phoneSheet === 'search') closeSearch();
        setPhoneSheet(null);
      } else if (listView) setPanel(null);
      else toOverview();
    };
    const itemTitle = selectedItem ? labelOf(selectedItem.nodeId)
      : selectedGroup ? groupTitle(selectedGroup)
        : selectedMissing ? selectedMissing.targetOwnerId : null;
    return (
      <>
        {phoneChrome?.(phoneControls)}
        <ConfigurationPhone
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
          category={listView ? (
            <ConfigurationCategoryList
              key={panel?.kind === 'group' ? panel.id : panel?.id}
              leading={panel?.kind === 'category' ? (
                <ConfigurationPhoneBack onBack={() => {
                  setPanel(null);
                  setPhoneSheet('browse');
                }} />
              ) : null}
              onClose={() => setPanel(null)}
              onSelect={(id) => {
                if (listView.groups) {
                  const group = groupsById.get(id);
                  if (group) selectGroup(group);
                } else selectItem(id);
              }}
              publishers={publisherOptions}
              rows={listView.rows}
              selectedId={mapSelectedId}
              title={listView.title}
              variant="sheet"
            />
          ) : null}
          checks={{
            count: blocked > 0 ? blocked : overlay.items.length,
            adjustments: diff.summary.changedNodes,
            actions: props.checksActions,
            checks: (
              <ConfigurationChecksPane
                dependentsOf={dependentsOf}
                graph={graph}
                labelOf={labelOf}
                onSelectItem={selectItem}
                overlay={overlay}
                runConflictAction={runConflictAction}
                statuses={statuses}
              />
            ),
            diff: <div className={styles.pane}><LocalPreviewUnifiedDiff diff={diff} /></div>,
          }}
          checksTab={checksTab}
          hasCard={hasCard}
          item={itemTitle !== null ? {
            title: itemTitle,
            details: (
              <ConfigurationDetails
                applyPackageContentAction={props.applyPackageContentAction}
                applySwitchAction={applySwitchAction}
                checking={props.checking}
                conflictsOf={conflictsOf}
                dependentsOf={dependentsOf}
                graph={graph}
                hasCard={hasCard}
                isCore={isCore}
                labelOf={labelOf}
                loadEntryContentDetail={props.loadEntryContentDetail}
                loadNodeDetail={recordingLoadNodeDetail}
                onOpenGroupList={(groupId) => {
                  const group = groupsById.get(groupId) ?? selectedGroup;
                  if (group) setPanel({ kind: 'group', id: group.id, group });
                }}
                onSelectItem={selectItem}
                requirementsOf={requirementsOf}
                revision={props.revision}
                selection={inspectorSelection}
                setPackageIntent={setPackageIntent}
                statuses={statuses}
              />
            ),
          } : null}
          itemCount={overview.itemCount}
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
              highlightIds={highlightIds}
              isCore={isCore}
              labelOf={labelOf}
              legendOpen={legendOpen}
              onLegendOpenChange={setLegendOpen}
              onSelect={selectMapNode}
              overview={displayed}
              selectedId={mapSelectedId}
              variant="phone"
            />
          )}
          onChecksTabChange={setChecksTab}
          onCloseSheet={closePhoneSheet}
          onOpenBrowse={() => setPhoneSheet('browse')}
          onOpenSearch={() => setPhoneSheet('search')}
          search={{
            field: (
              <ConfigurationSearchField
                activeDescendant={activeHit ? configurationHitId(activeHit) : null}
                inputRef={searchRef}
                onClose={() => undefined}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') {
                    onSearchKeyDown(event);
                    return;
                  }
                  event.preventDefault();
                  closePhoneSheet();
                }}
                onOpen={() => setSearchOpen(true)}
                onQueryChange={(value) => {
                  setQuery(value);
                  setSearchOpen(true);
                  setActiveIndex(0);
                }}
                open={query.trim().length > 0}
                query={query}
              />
            ),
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
    <div className={styles.body}>
      {commandBar({ openChecks })}
      <div className={styles.work} data-rail={railExpanded ? 'expanded' : 'collapsed'}>
        <ConfigurationBrowseRail
          categories={hasCard ? categories : null}
          expanded={railExpanded}
          itemCount={overview.itemCount}
          onOpenCategory={(id) => {
            setPanel((current) => (current?.kind === 'category' && current.id === id ? null : { kind: 'category', id }));
            setSelection(null);
          }}
          onSearch={focusSearch}
          onToggle={() => setRailPreference(!railExpanded)}
          openCategoryId={panel?.kind === 'category' ? panel.id : null}
          searchField={searchField}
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
            {listView ? (
              <ConfigurationCategoryList
                key={panel?.kind === 'group' ? panel.id : panel?.id}
                onClose={() => setPanel(null)}
                onSelect={(id) => {
                  if (listView.groups) {
                    const group = groupsById.get(id);
                    if (group) selectGroup(group);
                  } else selectItem(id);
                }}
                publishers={publisherOptions}
                rows={listView.rows}
                selectedId={mapSelectedId}
                title={listView.title}
              />
            ) : null}
          </ConfigurationMap>
        ) : (
          <section aria-labelledby="configuration-map-title" className={cn(styles.panel, styles.map)}>
            <div className={styles.head}>
              <h2 className={styles.crumbs} id="configuration-map-title">{t('map.dependencies')}</h2>
            </div>
            {stats && stats.length > 0 ? (
              <dl className={styles.stats}>
                {stats.map((stat) => (
                  <div data-empty={stat.value === '0' || undefined} key={stat.id}><dt>{stat.label}</dt><dd>{stat.value}</dd></div>
                ))}
              </dl>
            ) : null}
            <div className={styles.canvas}>
              <div className={styles.empty}>
                <h3>{t(surface === 'tavern' ? 'map.emptyTavern.title' : 'map.empty.title')}</h3>
                <p>{t(surface === 'tavern' ? 'map.emptyTavern.text' : 'map.empty.text')}</p>
                <p className={styles.muted}>{t(surface === 'tavern' ? 'map.emptyTavern.hint' : 'map.empty.hint')}</p>
              </div>
            </div>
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
          hasCard={hasCard}
          isCore={isCore}
          labelOf={labelOf}
          loadEntryContentDetail={props.loadEntryContentDetail}
          loadNodeDetail={recordingLoadNodeDetail}
          mutationDisabled={props.mutationDisabled}
          onOpenGroupList={(groupId) => {
            const group = groupsById.get(groupId) ?? selectedGroup;
            if (group) setPanel({ kind: 'group', id: group.id, group });
          }}
          onResetAll={props.onResetAll}
          onSelectItem={selectItem}
          onTabChange={setTab}
          onUndo={props.onUndo}
          overlay={overlay}
          requirementsOf={requirementsOf}
          revision={props.revision}
          runConflictAction={runConflictAction}
          selection={inspectorSelection}
          setPackageIntent={setPackageIntent}
          statuses={statuses}
          tab={tab}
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
