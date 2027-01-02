/** @vitest-environment jsdom */

import { diagnosticsMessages } from '@daoyuan/ui/messages';
import { injectionId } from '@daoyuan/content/workshop-identity';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';
import { localPreviewWorkspaceMessages } from '@daoyuan/previewer/ui/workspace-messages';
import { createEmptyLocalPreviewProjectionV1, createLocalPreviewDiagnosticOverlayViewModelV1 } from '@daoyuan/previewer/view-model';

import {
  configurationDiffFixture,
  configurationNodeDetailFixture,
  configurationTestIds as ids,
  heavyConfigurationGraph,
} from '@daoyuan/previewer/testing/configuration-overview-fixture';
import {
  ConfigurationWorkbench,
  type ConfigurationRailToggle,
  type ConfigurationWorkbenchProps,
} from './ConfigurationWorkbench';

const t = (key: keyof typeof configurationWorkbenchMessages.en, parameters?: MessageParameters) => (
  translate(configurationWorkbenchMessages, 'en', key, parameters)
);
/** The graph catalog, which also carries the explorer's and the preview's own messages. */
const graphT = (key: keyof typeof localPreviewGraphMessages.en, parameters?: MessageParameters) => (
  translate(localPreviewGraphMessages, 'en', key, parameters)
);
const diffT = (key: keyof typeof localPreviewWorkspaceMessages.en, parameters?: MessageParameters) => (
  translate(localPreviewWorkspaceMessages, 'en', key, parameters)
);

function literal(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function startsWith(text: string): RegExp {
  return new RegExp(`^${literal(text)}`, 'u');
}

const empty = createEmptyLocalPreviewProjectionV1();
const adjustedDiff: ConfigurationWorkbenchProps['diff'] = {
  groups: [],
  summary: { hasChanges: true, changedNodes: 4, changedEntries: 14 },
};

/** The heavy fixture's names and counts. */
const QINGYUN = '青云宗扩展';
const QINGYUN_PUBLISHER = '清风';
const LEIJIE = '雷劫重制';
const CORE = '道源核心';
const coreGroup = t('group.label', { name: t('group.name.mod', { count: 182 }), status: t('group.needOnly', { anchor: CORE }) });
const coreGroupTitle = t('group.name.mod', { count: 182 });
const searchLabel = t('search.label');
const modCategory = t('rail.categoryLabel', { label: t('category.mod'), count: 247 });
const cancelLeijie = graphT('cancel_installation_of_value', { value1: LEIJIE });

/** A map card by its item name, whatever its status, or with the given status. */
function itemCard(name: string, status?: string): RegExp | string {
  return status === undefined
    ? startsWith(`${name}, ${t('type.mod')}, `)
    : t('node.label', { name, type: t('type.mod'), status });
}

const pendingRead = () => new Promise<never>(() => undefined);
const entryContent: ConfigurationWorkbenchProps['entryContent'] = {
  loadEntryContent: pendingRead,
  reportFailure: () => null,
  loadReplacementBody: pendingRead,
  loadRestoreChanges: pendingRead,
};

function renderWorkbench(overrides: Partial<ConfigurationWorkbenchProps> = {}) {
  const props: ConfigurationWorkbenchProps = {
    analysis: heavyConfigurationGraph().verdict,
    graph: heavyConfigurationGraph(),
    overlay: empty.overlay,
    diff: empty.diff,
    hasCard: true,
    revision: 1,
    checking: false,
    applyPackageContentAction: vi.fn(async () => true),
    applySwitchAction: vi.fn(async () => true),
    entryContent,
    loadNodeDetail: vi.fn(() => new Promise<never>(() => undefined)),
    setPackageIntent: vi.fn(async () => true),
    restoreReplacementTargets: vi.fn(async () => true),
    undoDepth: 0,
    mutationDisabled: false,
    onUndo: vi.fn(),
    onResetAll: vi.fn(),
    commandBar: ({ openChecks }) => (
      <button onClick={openChecks} type="button">Verdict</button>
    ),
    ...overrides,
  };
  return { props, ...render(<ConfigurationWorkbench {...props} />) };
}

function map() {
  return screen.getByRole('group', { name: t('map.label') });
}

/** The map's heading: Dependencies over the overview, a breadcrumb back to it over a focus. */
function mapHeading() {
  const section = screen.getAllByRole('region').reverse().find((region) => region.contains(map()))!;
  return within(section).getByRole('heading', { level: 2 });
}

function expectOverview() {
  expect(mapHeading()).toHaveTextContent(t('map.dependencies'));
  expect(within(mapHeading()).queryByRole('button', { name: t('map.overview') })).not.toBeInTheDocument();
}

function expectFocusOn(name: string) {
  const heading = mapHeading();
  expect(within(heading).getByRole('button', { name: t('map.overview') })).toBeInTheDocument();
  expect(within(heading).getByText(name)).toBeInTheDocument();
}

/** The focus chip over the map: the status line that offers the way back. A phone sheet hides the map from the tree. */
function focusChip(back: string) {
  return screen.queryAllByRole('status', { hidden: true })
    .find((status) => within(status).queryByRole('button', { hidden: true, name: back })) ?? null;
}

function tab(name: string) {
  return screen.getByRole('tab', { name: startsWith(name) });
}

function rail() {
  return screen.getByRole('complementary', { name: t('rail.title') });
}

function stubWideViewport(matches: boolean) {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
}

/** jsdom lays nothing out: each element measures the given width. */
function stubWidth(width: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, width, 600));
}

beforeEach(() => stubWideViewport(true));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ConfigurationWorkbench overview', () => {
  it('draws the folded overview with group stacks', () => {
    renderWorkbench();
    expectOverview();
    expect(screen.getByText(t('map.metaOverview', { items: 312, nodes: 15, action: 3 }))).toBeInTheDocument();
    expect(within(map()).getByRole('button', { name: coreGroup })).toBeInTheDocument();
    expect(within(map()).getByRole('button', {
      name: t('group.label', { name: t('group.name.mod', { count: 36 }), status: t('group.buildOn', { anchor: QINGYUN }) }),
    })).toBeInTheDocument();
    expect(within(map()).getByRole('button', { name: itemCard(QINGYUN) })).toBeInTheDocument();
    // Members of a group are not drawn one by one.
    expect(within(map()).queryByRole('button', { name: /^凡人0,/u })).not.toBeInTheDocument();
  });

  it('opens a group’s list with a breakdown of enabled, updates and adjusted members', () => {
    renderWorkbench();
    fireEvent.click(within(map()).getByRole('button', { name: coreGroup }));
    const list = screen.getByRole('dialog', { name: coreGroupTitle });
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(0);
    const breakdown = screen.getByRole('region', { name: t('inspector.inGroup') });
    const terms = within(breakdown).getAllByRole('term').map((term) => term.textContent);
    const values = within(breakdown).getAllByRole('definition').map((value) => value.textContent);
    expect(terms).toEqual([t('inspector.enabled'), t('inspector.updates'), t('inspector.adjusted')]);
    expect(values[terms.indexOf(t('inspector.adjusted'))]).toBe('0');
  });

  it('closes a group’s list', () => {
    renderWorkbench();
    fireEvent.click(within(map()).getByRole('button', { name: coreGroup }));
    const list = screen.getByRole('dialog', { name: coreGroupTitle });
    fireEvent.click(within(list).getByRole('button', { name: t('list.close', { title: coreGroupTitle }) }));
    expect(screen.queryByRole('dialog', { name: coreGroupTitle })).not.toBeInTheDocument();
  });
});

describe('ConfigurationWorkbench focus', () => {
  it('redraws the selected item’s neighbourhood under a breadcrumb', () => {
    const onSelectedNodeIdChange = vi.fn();
    renderWorkbench({ onSelectedNodeIdChange });
    fireEvent.click(within(map()).getByRole('button', { name: itemCard(QINGYUN) }));

    expect(onSelectedNodeIdChange).toHaveBeenLastCalledWith(ids.qingyun);
    expectFocusOn(QINGYUN);
    expect(focusChip(t('map.backToOverview'))).toHaveTextContent(`${QINGYUN} · ${t('map.focusShown', { shown: 43, total: 312 })}`);
    expect(within(map()).queryByRole('button', { name: coreGroup })).not.toBeInTheDocument();
    const depth = screen.getByRole('group', { name: t('map.depth') });
    expect(within(depth).getByRole('button', { name: '2' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('narrows the neighbourhood to the chosen depth', () => {
    renderWorkbench();
    fireEvent.click(within(map()).getByRole('button', { name: itemCard(QINGYUN) }));
    const depth = screen.getByRole('group', { name: t('map.depth') });
    fireEvent.click(within(depth).getByRole('button', { name: '1' }));
    expect(within(depth).getByRole('button', { name: '1' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(t('map.metaFocus', { depth: 1, shown: 41, items: 312 }))).toBeInTheDocument();
    expect(within(map()).queryByRole('button', { name: startsWith(`${CORE},`) })).not.toBeInTheDocument();
  });

  it('goes back to the overview and clears the selection', () => {
    const onSelectedNodeIdChange = vi.fn();
    renderWorkbench({ onSelectedNodeIdChange });
    fireEvent.click(within(map()).getByRole('button', { name: itemCard(QINGYUN) }));
    fireEvent.click(screen.getByRole('button', { name: t('map.backToOverview') }));
    expectOverview();
    expect(onSelectedNodeIdChange).toHaveBeenLastCalledWith(null);
  });

  it('restores an item the page history selected', () => {
    renderWorkbench({ initialSelectedNodeId: ids.hanshan });
    expectFocusOn('寒山雪境');
    expect(screen.getByRole('tab', { name: t('inspector.details') })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('ConfigurationWorkbench rail', () => {
  it('lists categories with counts and a status bar', () => {
    renderWorkbench();
    expect(within(rail()).getByRole('button', { name: t('rail.categoryLabel', { label: t('category.action'), count: 3 }) })).toBeInTheDocument();
    expect(within(rail()).getByRole('button', { name: t('rail.categoryLabel', { label: t('category.changed'), count: 4 }) })).toBeInTheDocument();
    expect(within(rail()).getByRole('img', {
      name: t('rail.bar', { action: 3, changed: 2, warning: 6, inactive: 0, ok: 236 }),
    })).toBeInTheDocument();
  });

  it('lists a built-in graph item once and lets an uninstalled offer be added from the same list', async () => {
    const nodes = heavyConfigurationGraph().nodes.filter(node => node.nodeId === ids.jingjie || node.nodeId === ids.zongmen);
    const { props } = renderWorkbench({
      graph: { ...empty.graph, nodes },
      bundles: [
        { packageId: nodes[0]!.ownerId, displayName: 'Realm', installed: true, entries: [] },
        { packageId: injectionId, displayName: null, installed: false, entries: [
          { entryId: 'directory', name: 'Directory', enabled: false, editable: true },
        ] },
      ],
    });
    fireEvent.click(within(rail()).getByRole('button', { name: t('rail.categoryLabel', { label: t('category.dlc'), count: 3 }) }));
    const list = within(screen.getByRole('dialog', { name: t('category.dlc') }));
    fireEvent.click(list.getByRole('button', { name: startsWith(t('list.chip.builtin')) }));
    expect(list.getAllByRole('listitem')).toHaveLength(2);
    const name = graphT('injection.name');
    fireEvent.click(list.getByRole('button', { name: startsWith(name) }));
    expect(screen.getByText('Directory')).toBeVisible();
    expect(screen.getAllByRole('switch')).toHaveLength(1);
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: t('bundle.install', { name }) }));
    });
    expect(props.setPackageIntent).toHaveBeenCalledExactlyOnceWith(injectionId, { operation: 'add-unlocked' });
  });

  it('opens a category as its own windowed list, attention first', () => {
    renderWorkbench();
    fireEvent.click(within(rail()).getByRole('button', { name: modCategory }));
    expect(within(rail()).getByRole('button', { name: modCategory })).toHaveAttribute('aria-expanded', 'true');
    const list = screen.getByRole('dialog', { name: t('category.mod') });
    const rows = within(list).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent(/青云宗扩展|雷劫重制|灵兽图鉴/u);
    expect(rows.length).toBeLessThan(247);
    expect(within(list).getByText(t('list.rangeMore', { start: 1, end: 40, total: 247 }))).toBeInTheDocument();
  });

  it('filters a category’s list and focuses the picked item', () => {
    renderWorkbench();
    fireEvent.click(within(rail()).getByRole('button', { name: modCategory }));
    const list = screen.getByRole('dialog', { name: t('category.mod') });
    fireEvent.change(within(list).getByRole('searchbox', { name: t('list.filter', { title: t('category.mod') }) }), { target: { value: '青云' } });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(within(list).getByRole('button', { name: /青云剑诀/u }));
    expect(screen.queryByRole('dialog', { name: t('category.mod') })).not.toBeInTheDocument();
    expectFocusOn('青云剑诀');
  });

  it.each([
    { when: 'the viewport is below 1440px', wide: false, width: null, folded: true },
    { when: 'its own width in a host frame is below 88rem, however wide the viewport', wide: true, width: 1174, folded: true },
    { when: 'its own width in a host frame reaches 88rem', wide: true, width: 1408, folded: false },
  ])('folds=$folded when $when, with no collapse control of its own', ({ wide, width, folded }) => {
    stubWideViewport(wide);
    if (width !== null) stubWidth(width);
    renderWorkbench(width === null ? {} : { breakpoints: 'container', commandBar: undefined });
    if (folded) {
      // Folded, the rail keeps its category icons with counts and offers search as a button.
      expect(within(rail()).queryByRole('combobox')).not.toBeInTheDocument();
      expect(within(rail()).getByRole('button', { name: `${searchLabel} (/)` })).toBeInTheDocument();
      expect(within(rail()).getByRole('button', { name: t('rail.categoryLabel', { label: t('category.action'), count: 3 }) })).toBeInTheDocument();
    } else {
      expect(within(rail()).getByRole('combobox', { name: searchLabel })).toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: t('rail.toggle') })).not.toBeInTheDocument();
  });

  it('hands the rail to the top bar toggle inside the Workshop shell', () => {
    stubWideViewport(false);
    const register = vi.fn((_control: ConfigurationRailToggle) => null);
    renderWorkbench({ railToggle: register });
    const control = register.mock.lastCall?.[0];
    expect(control).toMatchObject({ expanded: false, controls: rail().id, label: t('rail.toggle') });
    act(() => control?.onToggle());
    expect(register.mock.lastCall?.[0]).toMatchObject({ expanded: true });
    expect(within(rail()).getByRole('combobox', { name: searchLabel })).toBeInTheDocument();
  });

  it('shows the empty rail before a card is read', () => {
    renderWorkbench({ hasCard: false, graph: empty.graph });
    expect(screen.getByText(t('rail.empty'))).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: t('map.empty.title') })).toBeInTheDocument();
    expect(screen.getByText(t('map.metaWhole', { items: 0 }))).toBeInTheDocument();
  });
});

describe('ConfigurationWorkbench empty canvas', () => {
  const selectFile = diffT('select_json_file');
  const dropZone = t('map.empty.dropZone');

  function dropOn(target: Element, file: File) {
    fireEvent.dragEnter(target, { dataTransfer: { types: ['Files'], files: [file] } });
    fireEvent.drop(target, { dataTransfer: { types: ['Files'], files: [file] } });
  }

  function emptyCanvas(disabled: boolean, onDropFile = vi.fn()) {
    return { action: <button type="button">{selectFile}</button>, disabled, onDropFile };
  }

  it('holds the picker’s Select JSON file above the drop hint', () => {
    renderWorkbench({ hasCard: false, graph: empty.graph, emptyCanvas: emptyCanvas(false) });
    const zone = screen.getByRole('region', { name: dropZone });
    expect(within(zone).getByRole('button', { name: selectFile })).toBeInTheDocument();
    expect(within(zone).getByText(t('map.empty.dropHint'))).toBeInTheDocument();
  });

  it('hands a dropped JSON file to the import and ignores what the input would not accept', () => {
    const onDropFile = vi.fn();
    renderWorkbench({ hasCard: false, graph: empty.graph, emptyCanvas: emptyCanvas(false, onDropFile) });
    const zone = screen.getByRole('region', { name: dropZone });
    const card = new File(['{}'], '林婉儿.json', { type: 'application/json' });
    dropOn(zone, card);
    dropOn(zone, new File(['x'], 'notes.txt', { type: 'text/plain' }));
    expect(onDropFile).toHaveBeenCalledTimes(1);
    expect(onDropFile).toHaveBeenCalledWith(card);
  });

  it('takes no drop while the picker is busy', () => {
    const onDropFile = vi.fn();
    renderWorkbench({ hasCard: false, graph: empty.graph, emptyCanvas: emptyCanvas(true, onDropFile) });
    dropOn(screen.getByRole('region', { name: dropZone }), new File(['{}'], 'a.json', { type: 'application/json' }));
    expect(onDropFile).not.toHaveBeenCalled();
  });

  it('offers no drop zone or file picker in Tavern', () => {
    renderWorkbench({ hasCard: false, graph: empty.graph, emptyCanvas: emptyCanvas(false), surface: 'tavern' });
    expect(screen.queryByRole('region', { name: dropZone })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: selectFile })).not.toBeInTheDocument();
    expect(screen.getByText(t('rail.emptyTavern'))).toBeInTheDocument();
  });
});

describe('ConfigurationWorkbench search', () => {
  function search(query: string) {
    const field = screen.getByRole('combobox', { name: searchLabel });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: query } });
    return field;
  }

  const scopeButton = (scope: 'all' | 'item' | 'group', count: number) => `${t(`search.scope.${scope}`)} ${count}`;

  it('focuses the field on / and groups results by scope', () => {
    renderWorkbench();
    fireEvent.keyDown(document.body, { key: '/' });
    const field = screen.getByRole('combobox', { name: searchLabel });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: '青云' } });
    const results = screen.getByRole('listbox', { name: t('search.results') });
    expect(within(results).getByRole('group', { name: t('search.scope.item') })).toBeInTheDocument();
    expect(within(results).getAllByRole('option')[0]).toHaveTextContent(QINGYUN);
    const scopes = screen.getByRole('group', { name: t('search.scope') });
    expect(within(scopes).getByRole('button', { name: scopeButton('item', 2) })).toBeInTheDocument();
    expect(within(scopes).getByRole('button', { name: scopeButton('group', 1) })).toBeInTheDocument();
  });

  it('narrows the results to one scope and back to all', () => {
    renderWorkbench();
    search('青云');
    const scopes = screen.getByRole('group', { name: t('search.scope') });
    fireEvent.click(within(scopes).getByRole('button', { name: scopeButton('group', 1) }));
    expect(within(scopes).getByRole('button', { name: scopeButton('group', 1) })).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1);
    fireEvent.click(within(scopes).getByRole('button', { name: scopeButton('all', 3) }));
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(3);
  });

  it('moves through the results with the arrow keys and focuses the hit on Enter', () => {
    renderWorkbench();
    const field = search('青云');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(within(screen.getByRole('listbox')).getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expectFocusOn(QINGYUN);
  });

  function renderWithEntry() {
    const graph = heavyConfigurationGraph();
    const detail = configurationNodeDetailFixture(graph, { nodeKind: 'package', ownerId: ids.zongmen.slice('package:'.length) });
    const loadNodeDetail = vi.fn(async () => ({
      ...detail,
      entries: [{ ...detail.entries[0]!, title: '宗门势力表' }],
    }));
    return renderWorkbench({ graph, loadNodeDetail, initialSelectedNodeId: ids.zongmen, baseline: 1 });
  }

  it('keeps the selected detail when a check finishes without a projection change', async () => {
    const { props, rerender } = renderWithEntry();
    search('势力');
    await screen.findByRole('group', { name: t('search.scope.entry') });
    rerender(<ConfigurationWorkbench {...props} checking />);
    rerender(<ConfigurationWorkbench {...props} />);
    expect(props.loadNodeDetail).toHaveBeenCalledOnce();
  });

  it('keeps loaded titles searchable while the same card refreshes', async () => {
    const { props, rerender } = renderWithEntry();
    search('势力');
    const entries = await screen.findByRole('group', { name: t('search.scope.entry') });
    expect(entries).toHaveTextContent('宗门势力表');
    expect(entries).toHaveTextContent(t('search.entryHit', { item: '宗门系统' }));
    rerender(<ConfigurationWorkbench {...props} revision={2} loadNodeDetail={pendingRead} />);
    expect(screen.getByRole('group', { name: t('search.scope.entry') })).toHaveTextContent('宗门势力表');
  });

  it('drops loaded titles when another card reuses the selected node ID', async () => {
    const { props, rerender } = renderWithEntry();
    search('势力');
    expect(await screen.findByRole('group', { name: t('search.scope.entry') })).toHaveTextContent('宗门势力表');
    rerender(<ConfigurationWorkbench {...props} baseline={2} revision={2} loadNodeDetail={pendingRead} />);
    expect(screen.getByText(t('search.none', { query: '势力' }))).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: t('search.scope.entry') })).not.toBeInTheDocument();
  });

  it('says when nothing matches and closes on Escape', () => {
    renderWorkbench();
    const field = search('zzz');
    expect(screen.getByText(t('search.none', { query: 'zzz' }))).toBeInTheDocument();
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});

describe('ConfigurationWorkbench checks', () => {
  it('says checking while a recheck keeps the last findings', () => {
    const overlay = { ...empty.overlay, state: 'conflict' as const };
    const { rerender, props } = renderWorkbench({ overlay });
    fireEvent.click(screen.getByRole('tab', { name: startsWith(t('inspector.checks')) }));
    const summary = () => within(screen.getByRole('tabpanel')).getAllByRole('status')[0];
    expect(summary()).toHaveTextContent(graphT('overlay.conflict.title'));
    rerender(<ConfigurationWorkbench {...props} analysis={{ status: 'checking', reason: 'checking' }} />);
    expect(summary()).toHaveTextContent(graphT('overlay.checking.title'));
    expect(summary()).not.toHaveTextContent(graphT('overlay.conflict.title'));
  });

  it('names the impact on grouped dependents and runs the existing conflict action', async () => {
    const { props } = renderWorkbench();
    fireEvent.click(screen.getByRole('button', { name: 'Verdict' }));
    // The count is what Resolve first lists: here the three items no finding names.
    expect(screen.getByRole('tab', { name: `${t('inspector.checks')} 3` })).toHaveAttribute('aria-selected', 'true');
    const affected = screen.getByRole('region', { name: startsWith(`${t('checks.affected')} · `) });
    expect(affected).toHaveTextContent(t('checks.impact', { count: 37, name: QINGYUN }));
    const finding = within(affected).getAllByRole('article')
      .find((article) => within(article).queryByRole('heading', { name: QINGYUN }))!;
    expect(within(finding).getByText(graphT('dependencies'))).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(within(affected).getByRole('button', { name: cancelLeijie }));
    });
    expect(props.setPackageIntent).toHaveBeenCalledWith(ids.leijie.slice('package:'.length), { operation: 'clear' });
  });
});

describe('ConfigurationWorkbench inspector, as the design draws it', () => {
  const conflictOverlay: ConfigurationWorkbenchProps['overlay'] = {
    ...empty.overlay,
    state: 'conflict',
    items: [
      { code: 'DEPENDENCY_CONFLICT', severity: 'blocked', nodeIds: [ids.qingyun, ids.leijie], edgeIds: [], unresolvedRelationIds: [], details: [], omittedDetailCount: 0, explanations: [] },
      { code: 'TAVERN_CHARACTER_SCRIPTS_DISABLED', severity: 'warning', nodeIds: [], edgeIds: [], unresolvedRelationIds: [], details: [], omittedDetailCount: 0, explanations: [] },
    ],
  };

  function renderConflict() {
    const rendered = renderWorkbench({ overlay: conflictOverlay, checksActions: <button type="button">{graphT('resolve_automatically')}</button> });
    const panel = screen.getByRole('tabpanel');
    const resolve = within(panel).getByRole('region', { name: `${t('checks.affected')} · 2` });
    return { ...rendered, panel, resolve, firstCard: within(resolve).getAllByRole('article')[0]! };
  }

  it('moves between text tabs with the arrow keys', () => {
    renderWorkbench();
    const tablist = screen.getByRole('tablist', { name: t('inspector.label') });
    const checks = within(tablist).getByRole('tab', { name: startsWith(t('inspector.checks')) });
    expect(checks).toHaveAttribute('aria-selected', 'true');
    expect(checks).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', checks.getAttribute('aria-controls'));
    checks.focus();
    fireEvent.keyDown(checks, { key: 'ArrowRight' });
    const adjustments = within(tablist).getByRole('tab', { name: startsWith(t('inspector.adjustments')) });
    expect(adjustments).toHaveAttribute('aria-selected', 'true');
    expect(adjustments).toHaveFocus();
    fireEvent.keyDown(adjustments, { key: 'Home' });
    expect(within(tablist).getByRole('tab', { name: t('inspector.details') })).toHaveAttribute('aria-selected', 'true');
  });

  it('shows unmanaged Worldbook entries and move guidance in Checks', () => {
    const code = 'TAVERN_UNMANAGED_WORLDBOOK_ENTRIES';
    const verdict = { status: 'verdict', verdict: 'invalid', reason: null, diagnosticCodes: [code] } as const;
    const graph = { ...empty.graph, verdict };
    const entries = [{ uid: 103, name: 'Personal rule' }, { uid: 104, name: 'My lore' }];
    const overlay = createLocalPreviewDiagnosticOverlayViewModelV1({
      graph, verdict,
      actualDiagnostics: [{ code, effect: 'blocking', subjects: [{ kind: 'third-party-entries', entries, omittedCount: 0 }] }],
    });
    renderWorkbench({ graph, overlay });
    fireEvent.click(screen.getByRole('button', { name: 'Verdict' }));

    const checks = within(screen.getByRole('tabpanel'));
    expect(checks.getByRole('heading', { name: graphT('unmanaged_entries_in_workshop_worldbook') })).toBeInTheDocument();
    expect(checks.getByText(graphT('unmanaged_entries_in_workshop_worldbook_detail'))).toBeInTheDocument();
    expect(checks.getAllByRole('listitem').map(({ textContent }) => textContent))
      .toEqual(entries.map((entry) => graphT('diagnostic.detail.thirdPartyEntry', entry)));
  });

  it('sums the checks in a note that carries the host’s actions', () => {
    const { panel } = renderConflict();
    const summary = within(panel).getAllByRole('status')[0]!;
    expect(summary).toHaveTextContent(graphT('overlay.conflict.title'));
    expect(within(summary).getByRole('button', { name: graphT('resolve_automatically') })).toBeInTheDocument();
  });

  it('draws one card per blocking finding with its category and fixes', async () => {
    const { props, firstCard } = renderConflict();
    expect(within(firstCard).getByText(graphT('dependencies'))).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(within(firstCard).getByRole('button', { name: cancelLeijie }));
    });
    expect(props.setPackageIntent).toHaveBeenCalledWith(ids.leijie.slice('package:'.length), { operation: 'clear' });
  });

  it('opens each item a finding names by its display name', () => {
    const { firstCard } = renderConflict();
    const title = within(firstCard).getByRole('heading', { name: t('checks.conflictTitle', { first: QINGYUN, second: LEIJIE }) });
    fireEvent.click(within(title).getByRole('button', { name: LEIJIE }));
    expect(screen.getByRole('tab', { name: t('inspector.details') })).toHaveAttribute('aria-selected', 'true');
    expectFocusOn(LEIJIE);
  });

  it('names a replacement’s packages as links under labelled facts', () => {
    const contributor = { packageId: ids.qingyun.slice('package:'.length), version: '1.0.0', entryId: 'entry_patch' };
    renderWorkbench({ overlay: { ...empty.overlay, state: 'blocked', items: [{
      code: 'REPLACEMENT_CONFLICT', severity: 'blocked', nodeIds: [ids.core, ids.qingyun, ids.leijie], edgeIds: [], unresolvedRelationIds: [],
      details: [{
        kind: 'replacement', reason: 'conflict', packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.heroine', ownerVersion: '5.7.0',
        pointer: '/worldbook/content', contributors: [contributor], omittedContributorCount: 0,
      }],
      omittedDetailCount: 0, explanations: [],
    }] } });
    fireEvent.click(screen.getByRole('button', { name: 'Verdict' }));
    const finding = screen.getAllByRole('article')
      .find((article) => within(article).queryByRole('heading', { name: graphT('replacements_conflict') }))!;
    const fact = (label: Parameters<typeof graphT>[0]) => within(finding).getByText(graphT(label)).nextElementSibling as HTMLElement;
    expect(fact('diagnostic.fact.field')).toHaveTextContent('/worldbook/content');
    // The item no line names is listed as affected.
    expect(within(finding).getByText(t('checks.affects')).nextElementSibling).toHaveTextContent(LEIJIE);
    fireEvent.click(within(fact('diagnostic.fact.contributors')).getByRole('button', { name: QINGYUN }));
    expectFocusOn(QINGYUN);
  });

  it('folds long evidence behind its count', () => {
    const entries = Array.from({ length: 7 }, (_, index) => ({ kind: 'third-party-entry' as const, name: `Rule ${index}`, uid: index }));
    renderWorkbench({ overlay: { ...empty.overlay, state: 'warning', items: [{
      code: 'TAVERN_THIRD_PARTY_ENTRIES_SKIPPED', severity: 'warning', nodeIds: [], edgeIds: [], unresolvedRelationIds: [],
      details: entries, omittedDetailCount: 0, explanations: [],
    }] } });
    fireEvent.click(screen.getByRole('button', { name: 'Verdict' }));
    const evidence = screen.getByRole('list', { name: t('checks.details') });
    expect(within(evidence).getAllByRole('listitem')).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: t('checks.showMore', { count: 3 }) }));
    expect(within(evidence).getAllByRole('listitem')).toHaveLength(7);
    expect(screen.getByRole('button', { name: t('checks.showFewer') })).toHaveAttribute('aria-expanded', 'true');
  });

  it('lists warnings under Notice', () => {
    const { panel } = renderConflict();
    expect(within(panel).getByRole('region', { name: `${t('checks.notice')} · 1` })).toBeInTheDocument();
  });

  it('focuses a finding’s item in the graph', () => {
    const { firstCard } = renderConflict();
    fireEvent.click(within(firstCard).getByRole('button', { name: t('checks.focus') }));
    expectFocusOn(QINGYUN);
  });

  describe('an item’s details', () => {
    async function openItemActions() {
      fireEvent.click(screen.getByRole('button', { name: t('inspector.actions') }));
      return within(await screen.findByRole('dialog', { name: t('inspector.actions') }));
    }

    async function renderItem() {
      const graph = heavyConfigurationGraph();
      const applySwitchAction = vi.fn(async () => true);
      const loadNodeDetail = vi.fn(async (request: { nodeKind: 'core' | 'package'; ownerId: string }) => (
        configurationNodeDetailFixture(graph, request)
      ));
      await act(async () => {
        renderWorkbench({ graph, applySwitchAction, loadNodeDetail, initialSelectedNodeId: ids.qingyun });
      });
      const panel = screen.getByRole('tabpanel');
      return { applySwitchAction, panel, entries: within(panel).getByRole('list', { name: t('inspector.entries', { count: 9 }) }) };
    }

    it('shows a partly enabled item’s runtime switch as mixed', async () => {
      const { panel } = await renderItem();
      const runtime = within(panel).getByRole('switch', { name: graphT('value_toggle', { value1: QINGYUN }) });
      expect(runtime).toHaveAttribute('aria-checked', 'mixed');
      expect(runtime).toHaveTextContent(graphT('partly_enabled'));
    });

    it('pages entries six at a time', async () => {
      const { panel, entries } = await renderItem();
      expect(within(entries).getAllByRole('listitem')).toHaveLength(6);
      expect(within(panel).getByText(t('list.range', { start: 1, end: 6, total: 9 }))).toBeInTheDocument();
      fireEvent.click(within(panel).getByRole('button', { name: t('inspector.nextPage') }));
      expect(within(entries).getAllByRole('listitem')).toHaveLength(3);
    });

    it('filters to adjusted entries, each saying how it moved', async () => {
      const { panel, entries } = await renderItem();
      fireEvent.click(within(panel).getByRole('button', { name: t('inspector.entriesAdjusted', { count: 3 }) }));
      expect(within(entries).getAllByRole('listitem')).toHaveLength(3);
      expect(within(entries).getAllByRole('listitem')[0]).toHaveTextContent(t('entry.offOn'));
    });

    describe('of the core', () => {
      const CONTROLLER = 'daoyuan.worldbook.xuantian.controller';
      const RESOURCES = Array.from({ length: 9 }, (_, index) => `daoyuan.worldbook.xuantian.resource_${index + 1}`);
      const POOL = 'daoyuan.regex.pool_1';
      type Detail = ReturnType<typeof configurationNodeDetailFixture>;
      type DetailEntry = Detail['entries'][number];

      function detailEntry(entryId: string, title: string, enabled: boolean, fields: Partial<DetailEntry> = {}): DetailEntry {
        return {
          entryId,
          title,
          kind: 'worldbook',
          enabled: { installed: enabled, next: enabled, default: enabled },
          notRunning: false,
          replacesLocalContent: false,
          editable: true,
          canResetSwitchDefault: false,
          content: { installedStatus: 'exact', nextStatus: 'exact', changedFromInstalled: false, detailAvailable: false, canRestoreOriginal: false },
          originalRestore: null,
          replacement: null,
          ...fields,
        };
      }

      function coreDetail(fields: Partial<Detail> = {}, poolReplacement: Partial<NonNullable<DetailEntry['replacement']>> = {}): Detail {
        const graph = heavyConfigurationGraph();
        return {
          ...configurationNodeDetailFixture(graph, { nodeKind: 'core', ownerId: 'daoyuan.core' }),
          label: { kind: 'core' },
          entries: [
            detailEntry(POOL, '角色池 1', true, {
              kind: 'regex',
              replacement: {
                target: { packageId: 'daoyuan.core', entryId: POOL },
                status: 'merged',
                change: 'preserved',
                providerCount: 2,
                providers: [
                  { label: { kind: 'named', name: '工坊角色池' }, version: '5.6.0' },
                  { label: { kind: 'named', name: '角色美化' }, version: '1.2.0' },
                ],
                pointers: ['/findRegex', '/replaceString'],
                conflicting: false,
                observation: 'differs',
                restorePending: false,
                canRestore: true,
                ...poolReplacement,
              },
            }),
            detailEntry(CONTROLLER, '玄天总控', true),
            ...RESOURCES.map((entryId, index) => detailEntry(entryId, `玄天资源 ${index + 1}`, false, index === 8
              ? { editable: false, enabled: { installed: null, next: null, default: false } }
              : {})),
          ],
          entryGroups: [{
            id: 'daoyuan.realm.xuantian',
            displayName: '玄天',
            description: '玄天境界',
            memberEntryIds: [CONTROLLER, ...RESOURCES],
            enabledCount: 1,
            totalCount: 10,
            unavailableEntryIds: [RESOURCES[8]!],
            canEnableAll: true,
            canDisableAll: true,
            canRestoreDefaults: false,
          }],
          ...fields,
        };
      }

      const coreContents = () => within(map()).getByRole('group', { name: t('core.contents', { name: CORE }) });

      async function renderCore(detail: Detail = coreDetail()) {
        const applySwitchAction = vi.fn(async () => true);
        const restoreReplacementTargets = vi.fn(async () => true);
        const { props, rerender } = renderWorkbench({
          applySwitchAction,
          restoreReplacementTargets,
          loadNodeDetail: async () => detail,
          initialSelectedNodeId: ids.core,
        });
        const panel = screen.getByRole('tabpanel');
        return {
          applySwitchAction,
          restoreReplacementTargets,
          panel,
          entries: await within(panel).findByRole('list', { name: t('inspector.entries', { count: detail.entries.length }) }),
          refresh: (next: Detail) => rerender(<ConfigurationWorkbench {...props} revision={2} loadNodeDetail={async () => next} />),
        };
      }

      function selectXuantian() {
        fireEvent.click(within(coreContents()).getByRole('button', { name: /玄天/u }));
      }

      it.each([
        [true, 'default_off'],
        [false, 'default_on'],
      ] as const)('distinguishes the original default from a saved switch set to %s', async (enabled, label) => {
        const entry = detailEntry(CONTROLLER, '玄天总控', enabled, {
          enabled: { installed: enabled, next: enabled, default: !enabled },
          canResetSwitchDefault: true,
        });
        const { entries } = await renderCore(coreDetail({ entries: [entry], entryGroups: [] }));
        expect(within(entries).getByRole('switch')).toHaveAttribute('aria-checked', String(enabled));
        expect(within(entries).getByText(graphT(label))).toBeVisible();
      });

      it('keeps a content-only edit in Adjusted and marks it separately from a switch change', async () => {
        const edited = detailEntry(CONTROLLER, '玄天总控', true);
        const toggled = detailEntry(POOL, '角色池', false, {
          enabled: { installed: true, next: false, default: true },
        });
        const { entries, panel } = await renderCore(coreDetail({
          entries: [
            { ...edited, content: { ...edited.content, installedStatus: 'modified', nextStatus: 'modified' } },
            toggled,
          ],
          entryGroups: [],
        }));
        fireEvent.click(within(panel).getByRole('button', { name: t('inspector.entriesAdjusted', { count: 2 }) }));
        const label = graphT('local_content_modified');
        const hint = within(entries).getByRole('button', { name: new RegExp(literal(label), 'u') });
        expect(hint.closest('li')).toHaveTextContent('玄天总控');
        expect(entries).not.toHaveTextContent(label);
      });

      it('shows group counts on the map and reserves the batch actions for the selected group', async () => {
        const { panel } = await renderCore();
        const card = within(coreContents()).getByRole('button', { name: /玄天/u });
        expect(card).toHaveTextContent(t('entryGroup.enabled', { enabled: 1, total: 10 }));
        expect(within(panel).queryByRole('button', { name: t('entryGroup.enableAll') })).not.toBeInTheDocument();
        expect(within(panel).getByRole('switch', { name: graphT('value_toggle', { value1: graphT('node.core') }) })).toBeDisabled();
        fireEvent.click(card);
        expect(within(panel).getByText(new RegExp(literal(t('entryGroup.unavailable', { count: 1 })), 'u'))).toBeVisible();
        expect(within(panel).queryByRole('switch', { name: graphT('value_toggle', { value1: graphT('node.core') }) })).not.toBeInTheDocument();
      });

      it('keeps built-ins usable and retries the groups in place after a failed core read', async () => {
        let unavailable = true;
        renderWorkbench({
          bundles: [{ packageId: injectionId, displayName: null, installed: false, entries: [] }],
          initialSelectedNodeId: ids.core,
          entryContent: { ...entryContent, reportFailure: () => 'Failure ID: fixture' },
          loadNodeDetail: async () => {
            if (unavailable) throw new Error('Fixture detail unavailable');
            return coreDetail();
          },
        });
        const frame = within(coreContents());
        const retry = await frame.findByRole('button', { name: t('core.retryGroups') });
        expect(frame.getByRole('button', { name: startsWith(graphT('injection.name')) })).toBeEnabled();
        unavailable = false;
        fireEvent.click(retry);
        fireEvent.click(await frame.findByRole('button', { name: t('entryGroup.kindPlural') }));
        expect(frame.getByRole('button', { name: /玄天/u })).toBeEnabled();
      });

      it('installs a built-in offer with no independent graph node directly from the core', async () => {
        const { props } = renderWorkbench({
          bundles: [{ packageId: injectionId, displayName: null, installed: false, entries: [] }],
          loadNodeDetail: async () => coreDetail(),
        });
        const name = graphT('injection.name');
        fireEvent.click(within(map()).getByRole('button', { name: startsWith(`${CORE},`) }));
        const frame = await within(map()).findByRole('group', { name: t('core.contents', { name: CORE }) });
        fireEvent.click(within(frame).getByRole('button', { name: new RegExp(literal(name), 'u') }));
        const panel = within(screen.getByRole('tabpanel'));
        await act(async () => {
          fireEvent.click(panel.getByRole('switch', { name: t('bundle.install', { name }) }));
        });
        expect(props.setPackageIntent).toHaveBeenCalledExactlyOnceWith(injectionId, { operation: 'add-unlocked' });
      });

      function searchBundle(value: string) {
        const { props } = renderWorkbench({
          initialSelectedNodeId: ids.core,
          bundles: [
            { packageId: 'dlc:daoyuan.jubaoqiankun', displayName: '聚宝乾坤', installed: true, entries: [
              { entryId: CONTROLLER, name: '玄天总控', enabled: true, editable: true },
              { entryId: POOL, name: 'MVU 状态栏', enabled: false, editable: true },
            ] },
            { packageId: 'dlc:daoyuan.taohuazhuozhuo', displayName: '桃花灼灼', installed: false, entries: [
              { entryId: 'flower', name: '桃花宗', enabled: null, editable: false },
              { entryId: 'garden', name: '桃源', enabled: null, editable: false },
            ] },
          ],
        });
        const frame = within(coreContents());
        fireEvent.click(frame.getByRole('button', { name: startsWith('聚宝乾坤') }));
        const panel = within(screen.getByRole('tabpanel'));
        fireEvent.change(panel.getByRole('searchbox'), { target: { value } });
        return { panel, frame, applySwitchAction: props.applySwitchAction };
      }

      it.each(['  ｍｖｕ ', POOL])('finds a built-in entry by %s and edits the matching core switch', async (query) => {
        const { panel, applySwitchAction } = searchBundle(query);
        expect(panel.getByRole('listitem').textContent).toBe(query === POOL ? `MVU 状态栏${POOL}` : 'MVU 状态栏');
        await act(async () => {
          fireEvent.click(panel.getByRole('switch', { name: graphT('value_toggle', { value1: 'MVU 状态栏' }) }));
        });
        expect(applySwitchAction).toHaveBeenCalledExactlyOnceWith({
          kind: 'set-entry-enabled', owner: { kind: 'core', id: 'daoyuan.core' }, entryId: POOL, enabled: true,
        });
      });

      it('clears an unmatched search to restore all built-in entries', () => {
        const { panel } = searchBundle('missing');
        expect(panel.getByText(t('list.empty'))).toBeVisible();
        fireEvent.click(panel.getByRole('button', { name: t('bundle.clearSearch') }));
        expect(panel.getByRole('searchbox')).toHaveValue('');
        expect(panel.getAllByRole('listitem')).toHaveLength(2);
      });

      it('opens another built-in without carrying over the entry search', () => {
        const { panel, frame } = searchBundle('玄天');
        fireEvent.click(frame.getByRole('button', { name: startsWith('桃花灼灼') }));
        expect(panel.getByRole('searchbox')).toHaveValue('');
        expect(panel.getByText('桃花宗')).toBeVisible();
      });

      it.each([
        ['entryGroup.enableAll', 'enable-all'],
        ['entryGroup.disableAll', 'disable-all'],
      ] as const)('runs %s as one batch of ordinary switch edits', async (label, action) => {
        const { applySwitchAction, panel } = await renderCore();
        selectXuantian();
        await act(async () => {
          fireEvent.click(within(panel).getByRole('button', { name: t(label) }));
        });
        expect(applySwitchAction).toHaveBeenCalledWith({ kind: 'apply-entry-group', groupId: 'daoyuan.realm.xuantian', action });
      });

      it('keeps the selected group across a revision and refreshes its counts and available actions', async () => {
        const initial = coreDetail();
        const { panel, refresh, applySwitchAction } = await renderCore(initial);
        selectXuantian();
        expect(within(panel).getByRole('button', { name: t('entryGroup.restoreDefaults') })).toBeDisabled();
        refresh({
          ...initial,
          entries: initial.entries.map(entry => entry.editable ? { ...entry, enabled: { ...entry.enabled, next: true } } : entry),
          entryGroups: [{ ...initial.entryGroups[0]!, enabledCount: 9, canEnableAll: false, canRestoreDefaults: true }],
        });
        expect(await within(coreContents()).findByText(t('entryGroup.enabled', { enabled: 9, total: 10 }))).toBeVisible();
        expect(within(panel).getByRole('button', { name: t('entryGroup.enableAll') })).toBeDisabled();
        await act(async () => {
          fireEvent.click(within(panel).getByRole('button', { name: t('entryGroup.restoreDefaults') }));
        });
        expect(applySwitchAction).toHaveBeenCalledWith({
          kind: 'apply-entry-group',
          groupId: 'daoyuan.realm.xuantian',
          action: 'restore-defaults',
        });
      });

      it('shows a group’s members with their own switches, one member edited at a time', async () => {
        const { applySwitchAction, panel } = await renderCore();
        selectXuantian();
        const entries = within(panel).getByRole('list', { name: t('inspector.entries', { count: 10 }) });
        expect(within(panel).getByText(t('list.range', { start: 1, end: 6, total: 10 }))).toBeInTheDocument();
        expect(within(entries).queryByText('角色池 1')).not.toBeInTheDocument();
        await act(async () => {
          fireEvent.click(within(entries).getByRole('switch', { name: graphT('value_toggle', { value1: '玄天资源 1' }) }));
        });
        expect(applySwitchAction).toHaveBeenCalledWith({
          kind: 'set-entry-enabled',
          owner: { kind: 'core', id: 'daoyuan.core' },
          entryId: RESOURCES[0],
          enabled: true,
        });
        fireEvent.click(within(coreContents()).getByRole('button', { name: t('core.details', { name: CORE }) }));
        expect(within(panel).getByText(t('list.range', { start: 1, end: 6, total: 11 }))).toBeInTheDocument();
      });

      it('starts at the first member when switching to another group on the map', async () => {
        const initial = coreDetail();
        const group = initial.entryGroups[0]!;
        const { panel } = await renderCore({
          ...initial,
          entryGroups: [group, {
            ...group,
            id: 'daoyuan.resources',
            displayName: '资源',
            memberEntryIds: RESOURCES,
            enabledCount: 0,
            totalCount: RESOURCES.length,
            canDisableAll: false,
          }],
        });
        selectXuantian();
        fireEvent.click(within(panel).getByRole('button', { name: t('inspector.nextPage') }));
        expect(within(panel).queryByText('玄天资源 1')).not.toBeInTheDocument();
        fireEvent.click(within(coreContents()).getByRole('button', { name: /资源/u }));
        expect(within(panel).getByText('玄天资源 1')).toBeVisible();
        expect(within(panel).queryByText('玄天总控')).not.toBeInTheDocument();
      });

      it('opens a merged Worldbook body as a line diff against its published original, with templates as text', async () => {
        const replacement = coreDetail().entries[0]!.replacement!;
        const original = ['天地初开。', '金丹三境。', '<%= name %> 入门。'].join('\n');
        const body = ['天地初开。', '金丹、元婴四境。', '<%= name %> 入门。'].join('\n');
        const entry = detailEntry(CONTROLLER, '玄天总控', true, {
          replacement: {
            ...replacement,
            target: { packageId: 'daoyuan.core', entryId: CONTROLLER },
            providerCount: 1,
            providers: [replacement.providers[0]!],
            pointers: ['/worldbook/content'],
            rebasedFrom: ['5.4.0'],
            change: 'added',
            observation: 'expected',
            canRestore: false,
          },
        });
        renderWorkbench({
          initialSelectedNodeId: ids.core,
          loadNodeDetail: async () => coreDetail({ entries: [entry], entryGroups: [], versions: { installed: '5.5.0', next: '5.5.0' } }),
          entryContent: {
            ...entryContent,
            loadReplacementBody: async ({ target }) => {
              if (target.entryId !== CONTROLLER) throw new Error('Unexpected selection');
              return { target, original, body };
            },
          },
        });
        const row = (await screen.findByText('玄天总控')).closest('li')!;
        expect(row).toHaveTextContent(t('replacement.state.merged'));
        expect(row).toHaveTextContent('工坊角色池v5.6.0');
        expect(row).toHaveTextContent(`${t('replacement.note.rebased', { owner: graphT('node.core'), versions: '5.4.0', current: '5.5.0' })} · ${t('replacement.change.added')}`);
        expect(row).not.toHaveTextContent(t('replacement.fields', { pointers: '/worldbook/content' }));
        fireEvent.click(within(row).getByRole('button', { name: t('replacement.showChanges') }));
        const panel = await screen.findByRole('region', { name: t('replacement.changesTitle', { owner: graphT('node.core'), version: '5.5.0' }) });
        const diff = await within(panel).findByRole('group', { name: 'Line changes' });
        const rows = Array.from(diff.querySelectorAll('.c-line-diff__row')).map((node) => [node.getAttribute('data-kind'), node.textContent]);
        expect(rows).toEqual([
          ['head', `工坊角色池 v5.6.0${t('replacement.blockLine', { line: 2 })}`],
          ['same', '1天地初开。'],
          ['del', '−金丹三境。'],
          ['ins', '2+金丹、元婴四境。'],
          ['same', '3<%= name %> 入门。'],
        ]);
        expect(within(row).getByRole('button', { name: t('replacement.hideChanges'), expanded: true })).toBeInTheDocument();
        fireEvent.click(within(panel).getByRole('button', { name: t('replacement.hideChanges') }));
        expect(screen.queryByRole('region', { name: t('replacement.changesTitle', { owner: graphT('node.core'), version: '5.5.0' }) })).not.toBeInTheDocument();
      });

      it('requests the signed bundle target for the combined body and both restore actions', async () => {
        const target = { packageId: 'dlc:daoyuan.taohuazhuozhuo', entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abc' };
        const entry = detailEntry('daoyuan.character.桃幽', '桃幽', true, {
          kind: 'character', replacement: { ...coreDetail().entries[0]!.replacement!, target },
        });
        const restoreReplacementTargets = vi.fn(async () => true);
        const loadReplacementBody = vi.fn(async () => ({ target, original: 'Original', body: 'Edited' }));
        renderWorkbench({
          initialSelectedNodeId: ids.core,
          loadNodeDetail: async () => coreDetail({ entries: [entry], entryGroups: [] }),
          entryContent: { ...entryContent, loadReplacementBody }, restoreReplacementTargets,
        });
        const row = (await screen.findByText('桃幽')).closest('li')!;
        fireEvent.click(within(row).getByRole('button', { name: t('replacement.showChanges') }));
        await screen.findByRole('group', { name: 'Line changes' });
        expect(loadReplacementBody).toHaveBeenCalledWith({ target }, expect.anything());
        const restore = { name: t('replacement.restoreLocalEdits') };
        await act(async () => { fireEvent.click(within(row).getByRole('button', restore)); });
        const actions = await openItemActions();
        await act(async () => { fireEvent.click(actions.getByRole('button', restore)); });
        expect(restoreReplacementTargets.mock.calls).toEqual([[[target]], [[target]]]);
      });

      it('reads an interrupted diff again after a check that changes nothing', async () => {
        const target = { packageId: 'dlc:daoyuan.taohuazhuozhuo', entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abc' };
        const entry = detailEntry('daoyuan.character.桃幽', '桃幽', true, {
          kind: 'character', replacement: { ...coreDetail().entries[0]!.replacement!, target },
        });
        const loadReplacementBody = vi.fn(async () => ({ target, original: 'Original', body: 'Edited' }));
        loadReplacementBody.mockRejectedValueOnce(new Error('superseded'));
        const { props, rerender } = renderWorkbench({
          initialSelectedNodeId: ids.core,
          loadNodeDetail: async () => coreDetail({ entries: [entry], entryGroups: [] }),
          entryContent: { ...entryContent, loadReplacementBody },
        });
        const row = (await screen.findByText('桃幽')).closest('li')!;
        await act(async () => { fireEvent.click(within(row).getByRole('button', { name: t('replacement.showChanges') })); });
        expect(screen.queryByRole('group', { name: 'Line changes' })).not.toBeInTheDocument();
        rerender(<ConfigurationWorkbench {...props} checking />);
        rerender(<ConfigurationWorkbench {...props} />);
        await screen.findByRole('group', { name: 'Line changes' });
        rerender(<ConfigurationWorkbench {...props} checking />);
        rerender(<ConfigurationWorkbench {...props} />);
        expect(loadReplacementBody).toHaveBeenCalledTimes(2);
      });

      it('restores an edited entry no patch touches, then shows what that changes', async () => {
        const target = { packageId: 'daoyuan.core', entryId: CONTROLLER };
        const restoreReplacementTargets = vi.fn(async () => true);
        const loadRestoreChanges = vi.fn(async () => ({
          target, changes: [{ fieldId: 'worldbook.content' as const, before: '玄天名录', after: '玄天名录\n孟婆' }],
        }));
        const detail = (pending: boolean) => async () => coreDetail({
          entries: [detailEntry(CONTROLLER, '玄天总控', true, { originalRestore: { target, pending } })], entryGroups: [],
        });
        const view = { initialSelectedNodeId: ids.core, restoreReplacementTargets, entryContent: { ...entryContent, loadRestoreChanges } };
        const { rerender, props } = renderWorkbench({ ...view, loadNodeDetail: detail(false) });
        const row = async () => (await screen.findByText('玄天总控')).closest('li')!;
        expect(within(await row()).queryByRole('button', { name: t('restore.showChanges') })).not.toBeInTheDocument();
        await act(async () => {
          fireEvent.click(within(await row()).getByRole('button', { name: graphT('restore_original') }));
        });
        expect(restoreReplacementTargets.mock.calls).toEqual([[[target]]]);
        expect(screen.getByText(t('restore.planned'))).toBeInTheDocument();

        rerender(<ConfigurationWorkbench {...props} loadNodeDetail={detail(true)} revision={2} />);
        fireEvent.click(await screen.findByRole('button', { name: t('restore.showChanges') }));
        const panel = await screen.findByRole('region', { name: t('restore.changesTitle', { name: '玄天总控' }) });
        expect(await within(panel).findByRole('heading', { name: graphT('field_worldbook_content') })).toBeInTheDocument();
        expect(within(panel).getByRole('group', { name: 'Line changes' })).toHaveTextContent('孟婆');
        expect(loadRestoreChanges).toHaveBeenCalledWith({ target }, expect.anything());
        expect(within(await row()).queryByRole('button', { name: graphT('restore_original') })).not.toBeInTheDocument();
      });

      const replacementCheck = (
        code: 'REPLACEMENT_CONFLICT' | 'REPLACEMENT_TARGET_INVALID',
        detail: Readonly<{ reason: 'conflict' | 'target-missing'; packageId: string; entryId: string }>,
      ): Partial<ConfigurationWorkbenchProps> => ({
        loadNodeDetail: async () => coreDetail(),
        overlay: { ...empty.overlay, state: 'blocked', items: [{
          code, severity: 'blocked', nodeIds: [ids.core], edgeIds: [], unresolvedRelationIds: [],
          details: [{ kind: 'replacement', ownerVersion: '5.7.0', pointer: null, contributors: [], omittedContributorCount: 0, ...detail }],
          omittedDetailCount: 0, explanations: [],
        }] },
      });

      it('opens a built-in DLC entry a check names in the core entry list', async () => {
        const entryId = RESOURCES[7]!;
        renderWorkbench({
          ...replacementCheck('REPLACEMENT_CONFLICT', { reason: 'conflict', packageId: injectionId, entryId }),
          bundles: [{ packageId: injectionId, displayName: null, installed: true, entries: [] }],
        });
        fireEvent.click(screen.getByRole('button', { name: entryId }));
        expect((await screen.findByText('玄天资源 8')).closest('li')).toHaveFocus();
      });

      it('leaves an entry its owner lacks as text, with the owner still a link', () => {
        renderWorkbench(replacementCheck('REPLACEMENT_TARGET_INVALID', {
          reason: 'target-missing', packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.gone',
        }));
        const evidence = within(screen.getByRole('list', { name: t('checks.details') }));
        expect(evidence.getByText('daoyuan.worldbook.gone')).toBeInTheDocument();
        expect(evidence.getAllByRole('button').map(({ textContent }) => textContent)).toEqual([CORE]);
        expect(screen.queryByRole('button', { name: t('checks.openEntry') })).not.toBeInTheDocument();
      });

      it('opens the exact directory from a warning and prevents edits while the session is read-only', async () => {
        const entryId = RESOURCES[7]!;
        const title = 'Directory';
        renderWorkbench({
          loadNodeDetail: async () => coreDetail(),
          mutationDisabled: true, undoDepth: 1,
          overlay: { ...empty.overlay, state: 'warning', items: [{
            code: 'STATIC_DIRECTORY_ENABLED', severity: 'warning', nodeIds: [], edgeIds: [], unresolvedRelationIds: [],
            details: [{ kind: 'static-directory', entryId, title, uid: 36, editable: true }],
            omittedDetailCount: 0, explanations: [],
          }] },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Verdict' }));
        expect(screen.getByRole('button', { name: t('checks.disableNamed', { name: title }) })).toBeDisabled();
        expect(screen.getByRole('button', { name: t('checks.undo') })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: title }));
        await screen.findByText('玄天资源 8');
        expect(document.activeElement).toHaveTextContent('玄天资源 8');
      });

      it('opens the entry a blocking check names, on its page of the list', async () => {
        const entryId = RESOURCES[7]!;
        renderWorkbench({
          loadNodeDetail: async () => coreDetail(),
          overlay: { ...empty.overlay, state: 'blocked', items: [{
            code: 'WORLDBOOK_DIRECTORY_INVALID', severity: 'blocked', nodeIds: [ids.core], edgeIds: [], unresolvedRelationIds: [],
            details: [{
              kind: 'replacement', reason: 'directory', packageId: 'daoyuan.core', entryId, ownerVersion: '5.7.0',
              pointer: null, contributors: [], omittedContributorCount: 0,
            }],
            omittedDetailCount: 0, explanations: [],
          }] },
        });
        fireEvent.click(screen.getByRole('button', { name: t('checks.openEntry') }));
        expect((await screen.findByText('玄天资源 8')).closest('li')).toHaveFocus();
        expect(screen.queryByText('玄天总控')).not.toBeInTheDocument();
      });

      it('restores local edits to a patched built-in entry, by entry and for the core', async () => {
        const { entries, restoreReplacementTargets } = await renderCore();
        const pool = within(entries).getAllByRole('listitem')[0]!;
        expect(pool).toHaveTextContent(t('replacement.state.merged'));
        expect(pool).toHaveTextContent('工坊角色池v5.6.0角色美化v1.2.0');
        expect(pool).toHaveTextContent(t('replacement.fields', { pointers: '/findRegex, /replaceString' }));
        expect(pool).toHaveTextContent(t('replacement.observation.differs'));
        await act(async () => {
          fireEvent.click(within(pool).getByRole('button', { name: t('replacement.restoreLocalEdits') }));
        });
        expect(restoreReplacementTargets).toHaveBeenLastCalledWith([{ packageId: 'daoyuan.core', entryId: POOL }]);
        const actions = await openItemActions();
        const all = actions.getByRole('button', { name: t('replacement.restoreLocalEdits') });
        await act(async () => {
          fireEvent.click(all);
        });
        expect(restoreReplacementTargets).toHaveBeenCalledTimes(2);
      });

      it('disables restoring local edits when the content matches what the patches expect', async () => {
        const { entries } = await renderCore(coreDetail({}, { observation: 'expected', canRestore: false }));
        expect(within(within(entries).getAllByRole('listitem')[0]!).queryByRole('button', { name: t('replacement.restoreLocalEdits') }))
          .not.toBeInTheDocument();
        const actions = await openItemActions();
        expect(actions.getByRole('button', { name: t('replacement.restoreLocalEdits') })).toBeDisabled();
      });

      it('marks an entry whose owner version changes as rewritten from the new original, with no restore', async () => {
        const { entries, panel } = await renderCore(coreDetail({}, { change: 'changed', observation: 'owner-changed', canRestore: false }));
        const pool = within(entries).getAllByRole('listitem')[0]!;
        expect(pool).toHaveTextContent(t('replacement.observation.owner-changed'));
        expect(pool).not.toHaveTextContent(t('replacement.observation.differs'));
        expect(within(pool).queryByRole('button', { name: t('replacement.restoreLocalEdits') })).not.toBeInTheDocument();
        expect(within(panel).getByText(t('replacement.rewriteWarning', { count: 1 }))).toBeInTheDocument();
      });

      it('names the contested field of conflicting patches on the entry', async () => {
        const { entries } = await renderCore(coreDetail({}, {
          status: 'conflict',
          pointers: ['/replaceString'],
          conflicting: true,
          canRestore: false,
        }));
        const pool = within(entries).getAllByRole('listitem')[0]!;
        expect(pool).toHaveTextContent(t('replacement.state.conflict'));
        expect(pool).toHaveTextContent(t('replacement.conflictFields', { pointers: '/replaceString' }));
      });

      it('warns that changing patches rewrites the patched entries and discards local edits', async () => {
        const { panel } = await renderCore(coreDetail({}, { change: 'changed' }));
        expect(within(panel).getByText(t('replacement.rewriteWarning', { count: 1 }))).toBeInTheDocument();
        expect(within(panel).getByText(new RegExp(literal(t('replacement.change.changed')), 'u'))).toBeInTheDocument();
      });
    });

    it('lists a package’s in-place replacements without a switch of their own', async () => {
      const graph = heavyConfigurationGraph();
      const detail = {
        ...configurationNodeDetailFixture(graph, { nodeKind: 'package', ownerId: ids.qingyun.slice('package:'.length) }),
        patches: [{
          entryId: 'entry_patch_heroine',
          version: '1.0.0',
          target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.heroine' },
          targetLabel: { kind: 'core' as const },
          status: 'conflict' as const,
          change: 'added' as const,
          providerCount: 2,
        }],
      };
      await act(async () => {
        renderWorkbench({ graph, loadNodeDetail: async () => detail, initialSelectedNodeId: ids.qingyun });
      });
      const panel = screen.getByRole('tabpanel');
      const patches = within(panel).getByRole('list', { name: t('replacement.heading', { count: 1 }) });
      const row = within(patches).getByRole('listitem');
      expect(row).toHaveTextContent(t('replacement.target', { owner: graphT('node.core'), entryId: 'daoyuan.worldbook.heroine' }));
      expect(row).toHaveTextContent(`${t('replacement.status.conflict')} · ${t('replacement.providers', { count: 2 })}`);
      expect(within(row).queryByRole('switch')).not.toBeInTheDocument();
      expect(within(panel).getByText(t('replacement.providerRewriteWarning', { count: 1 }))).toBeInTheDocument();
    });

    it('switches an entry off through the switch action', async () => {
      const { applySwitchAction, entries } = await renderItem();
      await act(async () => {
        fireEvent.click(within(entries).getByRole('switch', { name: graphT('value_toggle', { value1: '青云·门规' }) }));
      });
      expect(applySwitchAction).toHaveBeenCalledWith(expect.objectContaining({ kind: 'set-entry-enabled', enabled: false }));
    });
  });

  it('lists the adjustments under their four headings, each card saying what changes and why', () => {
    renderWorkbench({ diff: configurationDiffFixture() });
    fireEvent.click(tab(t('inspector.adjustments')));
    const panel = screen.getByRole('tabpanel');
    const region = (groupId: 'added' | 'version-changed' | 'removed' | 'settings-changed') => (
      within(panel).getByRole('region', { name: diffT(`diff.group.${groupId}`) })
    );
    const enabled = diffT('enabled_109');
    expect(within(region('version-changed')).getByText(`v1.0.0 → v1.1.0 · ${t('adjustments.versionLocked')}`)).toBeInTheDocument();
    // Items added or removed whole read as one line for their entries; settings list each entry.
    const added = within(region('added'));
    expect(added.getByText(`${diffT('not_installed')} → v2.4.1 · ${t('adjustments.yourSelection')}`)).toBeInTheDocument();
    expect(added.getByText(t('adjustments.entriesAdded', { count: 3 }))).toBeInTheDocument();
    expect(added.getByText(`${t('adjustments.absent')} → ${enabled}`)).toBeInTheDocument();
    const removed = within(region('removed'));
    expect(removed.getByText(new RegExp(` · ${literal(t('adjustments.explicitlyRemoved'))}$`, 'u'))).toBeInTheDocument();
    expect(removed.getByText(t('adjustments.entries', { count: 2 }))).toBeInTheDocument();
    expect(removed.getByText(`${enabled} → ${t('adjustments.remove')}`)).toBeInTheDocument();
    const settings = within(region('settings-changed'));
    expect(settings.getByText(t('adjustments.runtime', { change: `${diffT('all_enabled')} → ${diffT('partly_enabled')}` }))).toBeInTheDocument();
    expect(settings.getByText('雪狐')).toBeInTheDocument();
    expect(settings.getByText(`${enabled} → ${diffT('disabled_158')}`)).toBeInTheDocument();
  });

  it('draws a group’s members on the map and folds them back', () => {
    renderWorkbench();
    const drawn = within(map()).getAllByRole('button').length;
    fireEvent.click(within(map()).getByRole('button', { name: coreGroup }));
    const inspector = screen.getByRole('region', { name: t('inspector.label') });
    fireEvent.click(within(inspector).getByRole('button', { name: t('inspector.drawMembers') }));
    expect(within(map()).queryByRole('button', { name: coreGroup })).not.toBeInTheDocument();
    expect(within(map()).getAllByRole('button').length).toBeGreaterThan(drawn + 100);
    const fold = within(inspector).getByRole('button', { name: t('inspector.foldMembers') });
    expect(fold).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(fold);
    expect(within(map()).getByRole('button', { name: coreGroup })).toBeInTheDocument();
  });
});

describe('ConfigurationWorkbench inspector', () => {
  const conflict = {
    code: 'DEPENDENCY_CONFLICT' as const,
    severity: 'blocked' as const,
    nodeIds: [ids.qingyun, ids.leijie],
    edgeIds: [],
    unresolvedRelationIds: [],
    details: [],
    omittedDetailCount: 0,
    explanations: [],
  };
  const conflictOverlay = { ...empty.overlay, state: 'conflict' as const, items: [conflict] };
  const conflictNote = t('note.conflictWith', { name: LEIJIE, version: '2.4.1' });

  function selectQingyun() {
    fireEvent.click(within(map()).getByRole('button', { name: itemCard(QINGYUN) }));
    return screen.getByRole('region', { name: t('inspector.label') });
  }

  it('heads an item with its name, type, version, publisher and ID', () => {
    renderWorkbench();
    const inspector = selectQingyun();
    const title = within(inspector).getByRole('heading', { level: 3, name: startsWith(QINGYUN) });
    expect(title).toHaveAccessibleName(new RegExp(`^${QINGYUN} ${t('type.mod')} v\\d`, 'u'));
    expect(within(inspector).getAllByRole('heading', { name: new RegExp(QINGYUN, 'u') })).toHaveLength(1);
    expect(within(inspector).getByText(startsWith(t('publisher.id', { id: QINGYUN_PUBLISHER })))).toBeVisible();
    expect(within(inspector).getByTitle(ids.qingyun.slice('package:'.length))).toHaveTextContent(/^azure_cloud_sect$/u);
  });

  it('notes what an item conflicts with', () => {
    renderWorkbench();
    const inspector = selectQingyun();
    expect(within(inspector).getAllByRole('status').some((status) => status.textContent?.includes(conflictNote))).toBe(true);
  });

  it('lists requirements with their declared range and dependents the overview folds as their group', () => {
    renderWorkbench();
    const relations = within(selectQingyun()).getByRole('region', { name: t('inspector.relations') });
    expect(within(relations).getByRole('button', { name: '宗门系统 ^1.0.0' })).toBeInTheDocument();
    const groupName = t('group.name.mod', { count: 36 });
    fireEvent.click(within(relations).getByRole('button', { name: `${groupName} ${t('group.buildOn', { anchor: QINGYUN })}` }));
    expect(screen.getByRole('dialog', { name: groupName })).toBeInTheDocument();
  });

  it.each([
    { name: QINGYUN, status: t('status.conflict') },
    { name: LEIJIE, status: t('status.installConflict') },
  ])('labels $name’s map card with what it faces: $status', ({ name, status }) => {
    renderWorkbench({ overlay: conflictOverlay });
    expect(within(map()).getByRole('button', { name: itemCard(name, status) })).toBeInTheDocument();
  });

  it('labels a card missing a requirement with what it requires', () => {
    renderWorkbench({ overlay: conflictOverlay });
    expect(within(map()).getByRole('button', { name: startsWith(`灵兽图鉴, ${t('type.mod')}, ${t('status.requires', { name: 'mod:' })}`) })).toBeInTheDocument();
  });

  it('names no requirement that only the installed version declared', () => {
    const graph = heavyConfigurationGraph();
    renderWorkbench({ graph: {
      ...graph,
      nodes: graph.nodes.map((node) => (node.nodeId === ids.lingshou ? { ...node, attention: 'blocked' as const } : node)),
      unresolvedRelations: graph.unresolvedRelations.map((relation) => ({ ...relation, ranges: { actual: '>=0.3.0', proposed: null } })),
    } });
    const card = within(screen.getByRole('group', { name: t('map.label') })).getByRole('button', { name: startsWith('灵兽') });
    expect(card).toHaveAccessibleName(`灵兽图鉴, ${t('type.mod')}, ${t('status.action')}`);
  });

  it('words each conflict and missing requirement in Checks', () => {
    renderWorkbench({ overlay: conflictOverlay });
    const checks = screen.getByRole('tabpanel');
    expect(checks).toHaveTextContent([
      `${graphT('overlay.conflict.title')}.`,
      t('checks.summaryResolve', { count: 2 }),
      t('checks.summaryGrouped', { count: 309, total: 312 }),
    ].join(' '));
    expect(within(checks).getByRole('heading', { name: t('checks.conflictTitle', { first: QINGYUN, second: LEIJIE }) })).toBeInTheDocument();
    expect(checks).toHaveTextContent(t('checks.declaresConflict', { source: `${QINGYUN} 1.0.0`, target: LEIJIE, range: t('checks.anyVersion') }));
    expect(checks).toHaveTextContent(t('checks.youChose', { name: LEIJIE, version: '2.4.1' }));
    expect(within(checks).getByRole('heading', {
      name: graphT('diagnostic.relation.missing', { source: '灵兽图鉴', target: 'archive', range: '≥0.3.0' }),
    })).toBeInTheDocument();
    // The unnamed requirement reads by its local name; its whole ID stays in the title.
    expect(within(checks).getAllByText('archive')[0]).toHaveAttribute('title', expect.stringMatching(/^mod:\S+\.archive$/u));
  });

  it('offers to cancel the partner’s pending install from the item’s note', async () => {
    const { props } = renderWorkbench({ overlay: conflictOverlay });
    selectQingyun();
    const note = screen.getAllByRole('status').find((element) => element.textContent?.startsWith(conflictNote))!;
    expect(note).toHaveTextContent(t('note.buildOnIt', { what: '' }).trim());
    await act(async () => {
      fireEvent.click(within(note).getByRole('button', { name: cancelLeijie }));
    });
    expect(props.setPackageIntent).toHaveBeenCalledWith(expect.stringContaining('tribulation'), { operation: 'clear' });
  });

  it('takes a note’s way to Checks', () => {
    renderWorkbench();
    selectQingyun();
    fireEvent.click(screen.getByRole('button', { name: t('inspector.showInChecks') }));
    expect(tab(t('inspector.checks'))).toHaveAttribute('aria-selected', 'true');
  });

  function openAdjustments() {
    fireEvent.mouseDown(tab(t('inspector.adjustments')));
    fireEvent.click(tab(t('inspector.adjustments')));
  }

  it.each([
    { surface: 'file' as const, intro: 'adjustments.intro' as const },
    { surface: 'tavern' as const, intro: 'adjustments.introTavern' as const },
  ])('says when the $surface surface writes the adjustments', ({ surface, intro }) => {
    renderWorkbench({ diff: adjustedDiff, surface });
    openAdjustments();
    expect(screen.getByText(t(intro, { adjustments: 4, entries: 14 }))).toBeInTheDocument();
  });

  it('draws Undo and Reset all off with nothing to undo', () => {
    renderWorkbench({ diff: adjustedDiff });
    openAdjustments();
    expect(screen.getByRole('button', { name: t('adjustments.undoNone') })).toBeDisabled();
    expect(screen.getByRole('button', { name: t('adjustments.reset') })).toBeDisabled();
  });

  it('counts the undo steps and undoes one', () => {
    const { props } = renderWorkbench({ diff: adjustedDiff, undoDepth: 2 });
    openAdjustments();
    fireEvent.click(screen.getByRole('button', { name: t('adjustments.undo', { count: 2 }) }));
    expect(props.onUndo).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: t('adjustments.reset') })).toBeEnabled();
  });
});

describe('ConfigurationWorkbench on a phone', () => {
  const phoneSearch = t('phone.search', { count: 312 });
  const checksSheet = t('phone.sheet.checks');

  function renderPhone(overrides: Partial<ConfigurationWorkbenchProps> = {}) {
    let controls: Parameters<NonNullable<ConfigurationWorkbenchProps['phoneChrome']>>[0] | null = null;
    const rendered = renderWorkbench({
      layout: 'phone',
      phoneChrome: (value) => {
        controls = value;
        return null;
      },
      checksActions: <button type="button">{graphT('resolve_automatically')}</button>,
      ...overrides,
    });
    return { ...rendered, controls: () => controls! };
  }

  function openItemSheet() {
    fireEvent.click(within(map()).getByRole('button', { name: itemCard(QINGYUN) }));
    return screen.getByRole('dialog', { name: QINGYUN });
  }

  function openModList() {
    fireEvent.click(screen.getByRole('button', { name: t('rail.title') }));
    fireEvent.click(within(screen.getByRole('dialog', { name: t('rail.title') })).getByRole('button', { name: modCategory }));
    return screen.getByRole('region', { name: t('category.mod') });
  }

  it('draws the map under one row of Search and Browse', () => {
    renderPhone();
    expect(screen.getByRole('button', { name: phoneSearch })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('rail.title') })).toHaveAttribute('aria-expanded', 'false');
    expect(within(map()).getByRole('button', { name: coreGroup })).toBeInTheDocument();
  });

  it('leaves out the desktop map head, view controls, rail and inspector', () => {
    const { controls } = renderPhone();
    // The status line and find row stand in for the map's head and stats; the legend opens from the ⋯ menu.
    expect(screen.queryByText(t('map.metaOverview', { items: 312, nodes: 15, action: 3 }))).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('map.legend') })).not.toBeInTheDocument();
    // No view controls on the canvas: Fit view is the shell's float action while no sheet is open.
    expect(screen.queryByRole('group', { name: t('map.controls') })).not.toBeInTheDocument();
    expect(controls().fitView).toBeTypeOf('function');
    expect(screen.queryByRole('complementary', { name: t('rail.title') })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: t('inspector.label') })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('raises an item at half height, relations first, and focuses its neighbourhood', () => {
    renderPhone();
    const sheet = openItemSheet();
    expect(within(sheet).getByRole('button', { name: t('phone.raise') })).toBeInTheDocument();
    // Relations come first, each label counting its pills.
    expect(within(sheet).getByText(new RegExp(`^${literal(t('inspector.dependsOn'))} · \\d+$`, 'u'))).toBeInTheDocument();
    expect(focusChip(t('map.overview'))).toHaveTextContent(new RegExp(`^${QINGYUN} · ${literal(t('phone.focusShown', { shown: 43, total: 312 }))}`, 'u'));
  });

  it('pulls an item’s sheet up to full height', () => {
    renderPhone();
    const sheet = openItemSheet();
    fireEvent.click(within(sheet).getByRole('button', { name: t('phone.raise') }));
    expect(within(sheet).getByRole('button', { name: t('phone.lower') })).toBeInTheDocument();
  });

  it('closes an item’s sheet back to the overview', () => {
    renderPhone();
    const sheet = openItemSheet();
    fireEvent.click(within(sheet).getByRole('button', { name: t('phone.closeSheet', { title: QINGYUN }) }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(focusChip(t('map.overview'))).toBeNull();
  });

  it('shows a group’s breakdown, whose Open list opens its windowed list', () => {
    renderPhone();
    fireEvent.click(within(map()).getByRole('button', { name: coreGroup }));
    const sheet = screen.getByRole('dialog', { name: `${coreGroupTitle} ${t('group.needOnly', { anchor: CORE })}` });
    fireEvent.click(within(sheet).getByRole('button', { name: t('inspector.openList') }));
    const list = screen.getByRole('region', { name: coreGroupTitle });
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(0);
  });

  it('opens category tiles from Browse, a tile’s list, and goes back to Browse', () => {
    renderPhone();
    const browse = () => screen.getByRole('dialog', { name: t('rail.title') });
    fireEvent.click(screen.getByRole('button', { name: t('rail.title') }));
    fireEvent.click(within(browse()).getByRole('button', { name: modCategory }));
    expect(within(browse()).getByRole('region', { name: t('category.mod') })).toBeInTheDocument();
    fireEvent.click(within(browse()).getByRole('button', { name: t('rail.title') }));
    expect(within(browse()).getByRole('button', { name: modCategory })).toBeInTheDocument();
  });

  it('opens Checks from the status line with Auto-resolve in its header, taking Fit view out of the float slot', () => {
    const { controls } = renderPhone({ undoDepth: 2 });
    act(() => controls().openChecks());
    const sheet = screen.getByRole('dialog', { name: checksSheet });
    expect(within(sheet).getByRole('tab', { name: startsWith(`${t('inspector.checks')} · `) })).toHaveAttribute('aria-selected', 'true');
    expect(within(sheet).getByRole('button', { name: graphT('resolve_automatically') })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: t('checks.undo') })).toBeEnabled();
    expect(within(sheet).queryByRole('button', { name: t('adjustments.reset') })).not.toBeInTheDocument();
    expect(controls().fitView).toBeNull();
  });

  it.each(['phone', 'desktop'] as const)('says how to fix a core entry without counting what builds on the core on %s', (layout) => {
    const overlay: ConfigurationWorkbenchProps['overlay'] = {
      ...empty.overlay,
      state: 'blocked',
      items: [{
        code: 'WORLDBOOK_DIRECTORY_INVALID', severity: 'blocked', nodeIds: [ids.core], edgeIds: [], unresolvedRelationIds: [],
        details: [{
          kind: 'replacement', reason: 'directory', packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.玄天界关键人物',
          ownerVersion: '5.7.0', pointer: null, contributors: [], omittedContributorCount: 0,
          rows: [{ name: '小D', lines: [], omittedLineCount: 0 }], omittedRowCount: 0,
        }],
        omittedDetailCount: 0, explanations: [],
      }],
    };
    if (layout === 'phone') {
      const { controls } = renderPhone({ overlay });
      act(() => controls().openChecks());
    } else {
      renderWorkbench({ overlay });
      fireEvent.click(screen.getByRole('button', { name: 'Verdict' }));
    }
    const finding = screen.getAllByRole('article')
      .find((article) => within(article).queryByRole('heading', { name: graphT('worldbook_directory_invalid') }))!;
    expect(finding).toHaveTextContent('小D');
    expect(finding).toHaveTextContent(graphT('worldbook_directory_invalid_detail'));
    const count = heavyConfigurationGraph().edges.filter(({ targetNodeId }) => targetNodeId === ids.core).length;
    expect(count).toBeGreaterThan(1);
    expect(finding).not.toHaveTextContent(t('checks.impact', { count, name: CORE }));
    expect(finding).not.toHaveTextContent(t('checks.impactShort', { what: '', name: CORE }).trim());
  });

  it('carries Undo and Reset all in the Adjustments tab’s header instead of Auto-resolve', () => {
    const { controls } = renderPhone({ undoDepth: 2 });
    act(() => controls().openChecks());
    const sheet = screen.getByRole('dialog', { name: checksSheet });
    const adjustments = within(sheet).getByRole('tab', { name: startsWith(`${t('inspector.adjustments')} · `) });
    fireEvent.click(adjustments);
    expect(adjustments).toHaveAttribute('aria-selected', 'true');
    expect(within(sheet).queryByRole('button', { name: graphT('resolve_automatically') })).not.toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: t('adjustments.undo', { count: 2 }) })).toBeEnabled();
    expect(within(sheet).getByRole('button', { name: t('adjustments.reset') })).toBeEnabled();
  });

  it('heads an item’s sheet with its type, version and publisher', () => {
    renderPhone();
    const sheet = openItemSheet();
    expect(within(sheet).getAllByRole('heading', { name: new RegExp(QINGYUN, 'u') })).toHaveLength(1);
    expect(within(sheet).getByText(t('type.mod'))).toBeInTheDocument();
    expect(sheet).toHaveTextContent(`v1.0.0 · ${t('publisher.id', { id: QINGYUN_PUBLISHER })}`);
  });

  it('lists a category in two-line rows with its filter and every chip', () => {
    renderPhone();
    const list = openModList();
    const filter = within(list).getByRole('searchbox', { name: t('list.filter', { title: t('category.mod') }) });
    expect(filter).toHaveAttribute('placeholder', t('phone.filter.mod', { count: 247 }));
    expect(within(within(list).getByRole('group', { name: t('list.chips') })).getAllByRole('button')).toHaveLength(4);
    expect(list).toHaveTextContent(t('list.rangeMore', { start: 1, end: 40, total: 247 }).replace(/^1–\d+ /u, ''));
    fireEvent.change(filter, { target: { value: QINGYUN } });
    const row = within(list).getByRole('button', { name: startsWith(QINGYUN) });
    expect(within(row).getByText(QINGYUN_PUBLISHER)).toBeVisible();
  });

  it('closes the Checks sheet when a card focuses its item on the map', () => {
    const { controls } = renderPhone();
    act(() => controls().openChecks());
    const sheet = screen.getByRole('dialog', { name: checksSheet });
    fireEvent.click(within(sheet).getAllByRole('button', { name: t('checks.focusMap') })[0]!);
    expect(screen.queryByRole('dialog', { name: checksSheet })).not.toBeInTheDocument();
  });

  it('hands search to the top bar and lists results under it', () => {
    const { controls } = renderPhone();
    expect(controls().search).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: phoneSearch }));
    // The find row gives way; the shell's field drives the query.
    expect(screen.queryByRole('button', { name: phoneSearch })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(controls().search).toMatchObject({ label: searchLabel, value: '' });
    act(() => controls().search!.onValueChange('青云'));
    expect(within(screen.getByRole('listbox', { name: t('search.results') })).getAllByRole('option', { name: new RegExp(QINGYUN, 'u') })).not.toHaveLength(0);
  });

  it('opens the picked result’s sheet and gives the top bar back', async () => {
    const { controls } = renderPhone();
    fireEvent.click(screen.getByRole('button', { name: phoneSearch }));
    act(() => controls().search!.onValueChange('青云'));
    const results = screen.getByRole('listbox', { name: t('search.results') });
    fireEvent.click(within(results).getAllByRole('option', { name: new RegExp(QINGYUN, 'u') })[0]!);
    expect(await screen.findByRole('dialog', { name: QINGYUN })).toBeInTheDocument();
    expect(controls().search).toBeNull();
  });

  it('closes search from the top bar’s Cancel', () => {
    const { controls } = renderPhone();
    fireEvent.click(screen.getByRole('button', { name: phoneSearch }));
    act(() => controls().search!.onCancel());
    expect(controls().search).toBeNull();
    expect(screen.getByRole('button', { name: phoneSearch })).toBeInTheDocument();
  });

  const source = { title: 'Session expired', text: 'Open Workshop from Tavern again' };

  it('opens Checks at the item’s own finding and closes back to the item', () => {
    renderPhone({ overlay: {
      ...empty.overlay, state: 'conflict',
      items: [{
        code: 'DEPENDENCY_CONFLICT', severity: 'blocked', nodeIds: [ids.qingyun, ids.leijie], edgeIds: [],
        unresolvedRelationIds: [], details: [], omittedDetailCount: 0, explanations: [],
      }],
    } });
    fireEvent.click(within(openItemSheet()).getByRole('button', { name: t('inspector.showInChecks') }));
    const sheet = within(screen.getByRole('dialog', { name: checksSheet }));
    const finding = sheet.getAllByRole('article').find(article => (
      within(article).queryByRole('heading', { name: t('checks.conflictTitle', { first: QINGYUN, second: LEIJIE }) })
    ));
    expect(finding).toHaveFocus();
    fireEvent.click(sheet.getByRole('button', { name: t('phone.closeSheet', { title: checksSheet }) }));
    expect(screen.getByRole('dialog', { name: QINGYUN })).toBeInTheDocument();
  });

  it.each(['phone', 'desktop'] as const)('says on the empty %s page why no card is read and what to do', (layout) => {
    renderPhone({ layout, hasCard: false, graph: empty.graph, surface: 'tavern', sourceStatus: source });
    expect(screen.getByRole('heading', { name: source.title })).toBeVisible();
    expect(screen.getByText(source.text)).toBeVisible();
  });

  it.each(['phone', 'desktop'] as const)('says over the %s map that the card on screen is no longer current', (layout) => {
    renderPhone({ layout, surface: 'tavern', sourceStatus: source });
    expect(screen.getByText(source.text)).toHaveTextContent(`${source.title} ${source.text}`);
  });

  it.each([
    ['an open sheet', () => openItemSheet()],
    ['the search results', () => { fireEvent.click(screen.getByRole('button', { name: phoneSearch })); return document.body; }],
  ])('keeps the host’s failure in reach over %s', (_name, open) => {
    renderPhone({ phoneNotice: <button type="button">Read again</button> });
    expect(screen.queryByRole('button', { name: 'Read again' })).not.toBeInTheDocument();
    expect(within(open()).getByRole('button', { name: 'Read again' })).toBeVisible();
  });

  it('opens the legend from the page menu’s control', () => {
    const { controls } = renderPhone();
    expect(controls().legendOpen).toBe(false);
    act(() => controls().setLegendOpen(true));
    expect(screen.getByRole('dialog', { name: t('map.legend') })).toBeInTheDocument();
    expect(controls().legendOpen).toBe(true);
  });
});

describe('ConfigurationWorkbench in a host frame', () => {
  it.each(['checks', 'adjustments'] as const)('opens %s over a selection each time the host asks', (view) => {
    const { props, rerender } = renderWorkbench({ commandBar: undefined });
    for (let request = 0; request < 2; request += 1) {
      fireEvent.click(within(map()).getByRole('button', { name: itemCard(QINGYUN) }));
      expect(tab(t('inspector.details'))).toHaveAttribute('aria-selected', 'true');
      rerender(<ConfigurationWorkbench {...props} viewRequest={{ view }} />);
      expect(tab(t(`inspector.${view}`))).toHaveAttribute('aria-selected', 'true');
      expectOverview();
    }
  });
});

describe('ConfigurationWorkbench item details', () => {
  function deferredDetails() {
    const graph = heavyConfigurationGraph();
    const loads: Array<Readonly<{ ownerId: string; resolve(): void; reject(): void }>> = [];
    const loadNodeDetail: ConfigurationWorkbenchProps['loadNodeDetail'] = (request) => new Promise((resolve, reject) => {
      loads.push({
        ownerId: request.ownerId,
        resolve: () => resolve(configurationNodeDetailFixture(graph, request)),
        reject: () => reject(new Error('Fixture detail unavailable')),
      });
    });
    renderWorkbench({ loadNodeDetail, entryContent: { ...entryContent, reportFailure: () => 'Failure ID: fixture' } });
    return loads;
  }

  const select = (name: string) => fireEvent.click(within(map()).getByRole('button', { name: itemCard(name) }));
  const detailTitle = (name: string) => screen.getByRole('heading', { level: 3, name: startsWith(name) });

  it('keeps the latest selection when an earlier load settles late', async () => {
    const loads = deferredDetails();
    select(QINGYUN);
    expect(screen.getByText(graphT('loading_details'))).toBeInTheDocument();
    select(LEIJIE);
    expect(loads.map(({ ownerId }) => ownerId)).toEqual([ids.qingyun.slice('package:'.length), ids.leijie.slice('package:'.length)]);

    await act(async () => loads[1]!.resolve());
    expect(detailTitle(LEIJIE)).toBeInTheDocument();
    expect(screen.queryByText(graphT('loading_details'))).not.toBeInTheDocument();
    // The first item's late answer changes nothing.
    await act(async () => loads[0]!.resolve());
    expect(detailTitle(LEIJIE)).toBeInTheDocument();
  });

  it('says when a load fails and offers its report to copy', async () => {
    const loads = deferredDetails();
    select(QINGYUN);
    await act(async () => loads[0]!.reject());
    expect(screen.getByRole('alert')).toHaveTextContent(graphT('details_could_not_be_loaded'));
    expect(screen.getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics })).toBeInTheDocument();
  });

  const failure = () => screen.queryByText(graphT('details_could_not_be_loaded'));

  it('retries a failed load in place, once for repeated presses', async () => {
    const loads = deferredDetails();
    select(QINGYUN);
    await act(async () => loads[0]!.reject());
    const retry = screen.getByRole('button', { name: graphT('retry') });
    retry.focus();
    fireEvent.click(retry);
    fireEvent.click(screen.getByRole('button', { name: graphT('retrying') }));
    expect(loads).toHaveLength(2);
    // The failure stays in sight, and its button in focus, until the retry settles.
    expect(failure()).toBeVisible();
    expect(screen.getByRole('button', { name: graphT('retrying') })).toHaveFocus();

    await act(async () => loads[1]!.resolve());
    expect(failure()).not.toBeInTheDocument();
    expect(detailTitle(QINGYUN)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: t('inspector.label') })).toContainElement(document.activeElement as HTMLElement);
  });

  it('announces a retry that fails again', async () => {
    const loads = deferredDetails();
    select(QINGYUN);
    await act(async () => loads[0]!.reject());
    fireEvent.click(screen.getByRole('button', { name: graphT('retry') }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await act(async () => loads[1]!.reject());
    expect(screen.getByRole('alert')).toHaveTextContent(graphT('details_could_not_be_loaded'));
  });

  it('shows no failure for a load that another item replaced', async () => {
    const loads = deferredDetails();
    select(QINGYUN);
    select(LEIJIE);
    await act(async () => loads[0]!.reject());
    expect(failure()).not.toBeInTheDocument();
    await act(async () => loads[1]!.resolve());
    expect(detailTitle(LEIJIE)).toBeInTheDocument();
  });
});

describe('ConfigurationWorkbench rejected adjustments', () => {
  const rejected = graphT('the_adjustment_was_not_applied');

  async function renderEntries(applySwitchAction: ConfigurationWorkbenchProps['applySwitchAction'], overrides: Partial<ConfigurationWorkbenchProps> = {}) {
    const graph = heavyConfigurationGraph();
    await act(async () => {
      renderWorkbench({
        graph, applySwitchAction, initialSelectedNodeId: ids.qingyun,
        loadNodeDetail: async (request) => configurationNodeDetailFixture(graph, request),
        ...overrides,
      });
    });
    const rows = within(screen.getByRole('tabpanel')).getAllByRole('listitem').filter(row => within(row).queryByRole('switch'));
    const row = within(rows[0]!);
    return { row, control: row.getByRole('switch'), others: rows.slice(1) };
  }
  const press = async (control: HTMLElement) => { control.focus(); await act(async () => { fireEvent.click(control); }); };

  it('explains a rejected switch beside it, at its last confirmed state and with the focus kept', async () => {
    const { row, control, others } = await renderEntries(async () => false);
    const before = control.getAttribute('aria-checked');
    await press(control);
    expect(row.getByText(rejected)).toBeVisible();
    expect(control).toHaveAttribute('aria-checked', before);
    expect(control).toHaveFocus();
    for (const other of others) expect(within(other).queryByText(rejected)).not.toBeInTheDocument();
    // The session already announced this one.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('announces a switch failure that nothing else reported', async () => {
    const { control } = await renderEntries(async () => { throw new Error('Fixture action unavailable'); });
    await press(control);
    expect(screen.getByRole('alert')).toHaveTextContent(rejected);
  });

  it('says nothing about a switch that a newer change replaced', async () => {
    const { control } = await renderEntries(async () => null);
    await press(control);
    expect(screen.queryByText(rejected)).not.toBeInTheDocument();
  });

  it('clears the explanation once the switch is applied', async () => {
    const applySwitchAction = vi.fn(async () => true).mockResolvedValueOnce(false);
    const { control } = await renderEntries(applySwitchAction);
    await press(control);
    expect(screen.getByText(rejected)).toBeVisible();
    await press(control);
    expect(screen.queryByText(rejected)).not.toBeInTheDocument();
  });
});
