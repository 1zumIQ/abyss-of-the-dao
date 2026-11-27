/** @vitest-environment jsdom */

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
  summary: { hasChanges: true, changedNodes: 4, changedEntries: 14, unchangedNodes: 308 },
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

function renderWorkbench(overrides: Partial<ConfigurationWorkbenchProps> = {}) {
  const props: ConfigurationWorkbenchProps = {
    graph: heavyConfigurationGraph(),
    overlay: empty.overlay,
    diff: empty.diff,
    hasCard: true,
    revision: 1,
    checking: false,
    applyPackageContentAction: vi.fn(async () => true),
    applySwitchAction: vi.fn(async () => true),
    loadEntryContentDetail: vi.fn(() => new Promise<never>(() => undefined)),
    loadNodeDetail: vi.fn(() => new Promise<never>(() => undefined)),
    setPackageIntent: vi.fn(async () => true),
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
    const register = vi.fn<(control: ConfigurationRailToggle | null) => void>();
    renderWorkbench({ useRailToggle: register });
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

  it('searches entry titles once an item’s details load', async () => {
    const loadNodeDetail = vi.fn(async () => ({
      nodeId: ids.zongmen,
      entries: [{ entryId: 'daoyuan.sects.worldbook.势力', kind: 'worldbook', title: '宗门势力表' }],
    }) as never);
    await act(async () => {
      renderWorkbench({ loadNodeDetail, initialSelectedNodeId: ids.zongmen });
    });
    expect(loadNodeDetail).toHaveBeenCalled();
    search('势力');
    const results = await screen.findByRole('listbox', { name: t('search.results') });
    const entries = within(results).getByRole('group', { name: t('search.scope.entry') });
    expect(entries).toHaveTextContent('宗门势力表');
    expect(entries).toHaveTextContent(t('search.entryHit', { item: '宗门系统' }));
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
      { code: 'DEPENDENCY_CONFLICT', severity: 'blocked', nodeIds: [ids.qingyun, ids.leijie], edgeIds: [], unresolvedRelationIds: [], explanations: [] },
      { code: 'TAVERN_CHARACTER_SCRIPTS_DISABLED', severity: 'warning', nodeIds: [], edgeIds: [], unresolvedRelationIds: [], explanations: [] },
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
    for (const entry of entries) {
      expect(checks.getByText(graphT('diagnostic.detail.thirdPartyEntry', entry))).toBeInTheDocument();
    }
    expect(checks.getByRole('status')).toHaveTextContent(t('checks.summaryWithoutNode'));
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
    async function renderItem() {
      const graph = heavyConfigurationGraph();
      const applySwitchAction = vi.fn(async () => true);
      const loadNodeDetail = vi.fn(async (request: { nodeKind: 'component' | 'package'; ownerId: string }) => (
        configurationNodeDetailFixture(graph, request)
      ));
      await act(async () => {
        renderWorkbench({ graph, applySwitchAction, loadNodeDetail: loadNodeDetail as never, initialSelectedNodeId: ids.qingyun });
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
      name: new RegExp(`^${literal(graphT('diagnostic.relation.missing', { source: '灵兽图鉴', target: 'TARGET', range: '≥0.3.0' })).replace('TARGET', 'mod:\\S+')}$`, 'u'),
    })).toBeInTheDocument();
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
    expect(within(sheet).queryByRole('button', { name: startsWith(t('adjustments.undoNone')) })).not.toBeInTheDocument();
    expect(controls().fitView).toBeNull();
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
    expect(within(sheet).getByRole('button', { name: t('phone.closeSheet', { title: QINGYUN }) })).toBeInTheDocument();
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

  it('says Connecting before the Tavern session is up', () => {
    renderPhone({ hasCard: false, graph: empty.graph, surface: 'tavern', tavernConnecting: true });
    expect(screen.getByRole('heading', { name: t('tavern.line.connecting') })).toBeInTheDocument();
    expect(screen.getByText(t('phone.emptyTavern.text'))).toBeInTheDocument();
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
  it('opens Checks over a selection when the host asks', () => {
    const { props, rerender } = renderWorkbench({ commandBar: undefined, checksRequest: 0 });
    fireEvent.click(within(map()).getByRole('button', { name: itemCard(QINGYUN) }));
    expect(tab(t('inspector.details'))).toHaveAttribute('aria-selected', 'true');
    rerender(<ConfigurationWorkbench {...props} checksRequest={1} />);
    expect(tab(t('inspector.checks'))).toHaveAttribute('aria-selected', 'true');
    expectOverview();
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
    renderWorkbench({ loadNodeDetail });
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

  it('says when a load fails', async () => {
    const loads = deferredDetails();
    select(QINGYUN);
    await act(async () => loads[0]!.reject());
    expect(screen.getByRole('alert')).toHaveTextContent(graphT('details_temporarily_unavailable'));
  });
});
