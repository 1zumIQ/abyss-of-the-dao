/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';

import {
  configurationTestIds as ids,
  heavyConfigurationGraph,
} from '@daoyuan/previewer/testing/configuration-overview-fixture';
import {
  ConfigurationWorkbench,
  type ConfigurationRailToggle,
  type ConfigurationWorkbenchProps,
} from './ConfigurationWorkbench';

const empty = createEmptyLocalPreviewProjectionV1();
const adjustedDiff: ConfigurationWorkbenchProps['diff'] = {
  groups: [],
  summary: { hasChanges: true, changedNodes: 4, changedEntries: 14, unchangedNodes: 308 },
};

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

function mapTitle() {
  return document.getElementById('configuration-map-title');
}

function map() {
  return screen.getByRole('group', { name: 'Configuration map' });
}

function stubWideViewport(matches: boolean) {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
}

beforeEach(() => stubWideViewport(true));
afterEach(() => vi.unstubAllGlobals());

describe('ConfigurationWorkbench overview', () => {
  it('draws the folded overview with group stacks', () => {
    renderWorkbench();
    expect(mapTitle()).toHaveTextContent('Dependencies');
    expect(screen.getByText('312 items in 15 nodes · 3 requiring action')).toBeInTheDocument();
    expect(within(map()).getByRole('button', { name: '182 MODs need only 道源核心, group' })).toBeInTheDocument();
    expect(within(map()).getByRole('button', { name: '36 MODs build on 青云宗扩展, group' })).toBeInTheDocument();
    expect(within(map()).getByRole('button', { name: /^青云宗扩展, MOD, / })).toBeInTheDocument();
    // Members of a group are not drawn one by one.
    expect(within(map()).queryByRole('button', { name: /^凡人0,/ })).not.toBeInTheDocument();
  });

  it('shows a group breakdown and opens its list', () => {
    renderWorkbench();
    fireEvent.click(within(map()).getByRole('button', { name: '182 MODs need only 道源核心, group' }));
    const list = screen.getByRole('dialog', { name: '182 MODs' });
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(0);
    // Three counts: enabled, updates and adjusted members.
    const breakdown = screen.getByRole('region', { name: 'In this group' });
    expect(within(breakdown).getAllByRole('term').map((term) => term.textContent)).toEqual(['Enabled', 'Updates', 'Adjusted']);
    expect(breakdown).toHaveTextContent('Adjusted0');
    fireEvent.click(within(list).getByRole('button', { name: 'Close 182 MODs' }));
    expect(screen.queryByRole('dialog', { name: '182 MODs' })).not.toBeInTheDocument();
  });
});

describe('ConfigurationWorkbench focus', () => {
  it('redraws the selected item’s neighbourhood with a breadcrumb back', () => {
    const onSelectedNodeIdChange = vi.fn();
    renderWorkbench({ onSelectedNodeIdChange });
    fireEvent.click(within(map()).getByRole('button', { name: /^青云宗扩展, MOD, / }));

    expect(onSelectedNodeIdChange).toHaveBeenLastCalledWith(ids.qingyun);
    expect(mapTitle()).toHaveTextContent('Overview青云宗扩展');
    expect(screen.getByText('青云宗扩展 · 43 of 312 shown')).toBeInTheDocument();
    expect(within(map()).queryByRole('button', { name: /182 MODs/ })).not.toBeInTheDocument();

    const depth = screen.getByRole('group', { name: 'Depth' });
    expect(within(depth).getByRole('button', { name: '2' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(depth).getByRole('button', { name: '1' }));
    expect(screen.getByText('depth 1 · 41 of 312 items')).toBeInTheDocument();
    expect(within(map()).queryByRole('button', { name: /^道源核心,/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Back to overview' }));
    expect(mapTitle()).toHaveTextContent('Dependencies');
    expect(onSelectedNodeIdChange).toHaveBeenLastCalledWith(null);
  });

  it('restores an item the page history selected', () => {
    renderWorkbench({ initialSelectedNodeId: ids.hanshan });
    expect(mapTitle()).toHaveTextContent('Overview寒山雪境');
    expect(screen.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('ConfigurationWorkbench rail', () => {
  it('lists categories with counts and opens one as its own list', () => {
    renderWorkbench();
    const rail = screen.getByRole('complementary', { name: 'Browse' });
    expect(within(rail).getByRole('button', { name: 'Needs action, 3' })).toBeInTheDocument();
    expect(within(rail).getByRole('button', { name: 'Changed, 4' })).toBeInTheDocument();
    expect(within(rail).getByRole('img', { name: '3 need action, 2 changed, 6 with warnings, 0 not active, 236 fine' })).toBeInTheDocument();

    fireEvent.click(within(rail).getByRole('button', { name: 'MOD, 247' }));
    const list = screen.getByRole('dialog', { name: 'MOD' });
    // Attention first.
    const rows = within(list).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent(/青云宗扩展|雷劫重制|灵兽图鉴/u);
    expect(rows.length).toBeLessThan(247);
    expect(within(list).getByText('1–40 of 247')).toBeInTheDocument();

    fireEvent.change(within(list).getByRole('searchbox', { name: 'Filter MOD' }), { target: { value: '青云' } });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(within(list).getByRole('button', { name: /青云剑诀/u }));
    expect(screen.queryByRole('dialog', { name: 'MOD' })).not.toBeInTheDocument();
    expect(mapTitle()).toHaveTextContent('Overview青云剑诀');
  });

  it('collapses to category icons with counts below 1440px', () => {
    stubWideViewport(false);
    renderWorkbench();
    const rail = screen.getByRole('complementary', { name: 'Browse' });
    expect(within(rail).queryByRole('combobox')).not.toBeInTheDocument();
    expect(within(rail).getByRole('button', { name: 'Needs action, 3' })).toBeInTheDocument();
    fireEvent.click(within(rail).getByRole('button', { name: 'Expand browse' }));
    expect(screen.getByRole('combobox', { name: 'Search items, groups and entries' })).toBeInTheDocument();
  });

  it('hands the rail to the top bar toggle inside the Workshop shell, with no collapse control of its own', () => {
    stubWideViewport(false);
    const register = vi.fn<(control: ConfigurationRailToggle | null) => void>();
    const useRailToggle = (control: ConfigurationRailToggle | null) => {
      register(control);
      return true;
    };
    renderWorkbench({ useRailToggle });
    const rail = screen.getByRole('complementary', { name: 'Browse' });
    expect(rail).toHaveAttribute('id', 'configuration-browse-sidebar');
    expect(within(rail).queryByRole('button', { name: /Expand browse|Collapse browse/u })).not.toBeInTheDocument();
    const control = register.mock.lastCall?.[0];
    expect(control).toMatchObject({ expanded: false, controls: 'configuration-browse-sidebar', label: 'Toggle browse sidebar' });
    act(() => control?.onToggle());
    expect(register.mock.lastCall?.[0]).toMatchObject({ expanded: true });
    expect(screen.getByRole('combobox', { name: 'Search items, groups and entries' })).toBeInTheDocument();
  });

  it('shows the empty rail before a card is read', () => {
    renderWorkbench({ hasCard: false, graph: empty.graph });
    expect(screen.getByText('Categories, counts and search appear after you select a character card.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Select a character card' })).toBeInTheDocument();
    expect(screen.getByText('0 items')).toBeInTheDocument();
  });
});

describe('ConfigurationWorkbench empty canvas', () => {
  function dropOn(target: Element, file: File) {
    fireEvent.dragEnter(target, { dataTransfer: { types: ['Files'], files: [file] } });
    fireEvent.drop(target, { dataTransfer: { types: ['Files'], files: [file] } });
  }

  it('holds the picker’s Select JSON file and hands a dropped JSON file to the same import', () => {
    const onDropFile = vi.fn();
    renderWorkbench({
      hasCard: false,
      graph: empty.graph,
      emptyCanvas: { action: <button type="button">Select JSON file</button>, disabled: false, onDropFile },
    });
    const zone = screen.getByRole('region', { name: 'Drop a character card JSON file' });
    expect(within(zone).getByRole('button', { name: 'Select JSON file' })).toBeInTheDocument();
    expect(zone).toHaveTextContent('or drop it here · SillyTavern card JSON, max 16 MiB');

    const card = new File(['{}'], '林婉儿.json', { type: 'application/json' });
    dropOn(zone, card);
    expect(onDropFile).toHaveBeenCalledWith(card);
    // What the input would not accept is not imported.
    dropOn(zone, new File(['x'], 'notes.txt', { type: 'text/plain' }));
    expect(onDropFile).toHaveBeenCalledTimes(1);
  });

  it('takes no drop while the picker is busy, and none in Tavern', () => {
    const onDropFile = vi.fn();
    const emptyCanvas = { action: <button type="button">Select JSON file</button>, disabled: true, onDropFile };
    const { unmount } = renderWorkbench({ hasCard: false, graph: empty.graph, emptyCanvas });
    dropOn(screen.getByRole('region', { name: 'Drop a character card JSON file' }), new File(['{}'], 'a.json', { type: 'application/json' }));
    expect(onDropFile).not.toHaveBeenCalled();
    unmount();

    renderWorkbench({ hasCard: false, graph: empty.graph, emptyCanvas: { ...emptyCanvas, disabled: false }, surface: 'tavern' });
    expect(screen.queryByRole('region', { name: 'Drop a character card JSON file' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Select JSON file' })).not.toBeInTheDocument();
    expect(screen.getByText('Categories, counts and search appear after the character is read.')).toBeInTheDocument();
  });
});

describe('ConfigurationWorkbench search', () => {
  it('groups results by scope and focuses the hit on Enter', () => {
    renderWorkbench();
    fireEvent.keyDown(document.body, { key: '/' });
    const field = screen.getByRole('combobox', { name: 'Search items, groups and entries' });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: '青云' } });

    const results = screen.getByRole('listbox', { name: 'Search results' });
    expect(within(results).getByRole('group', { name: 'Items' })).toBeInTheDocument();
    expect(within(results).getAllByRole('option')[0]).toHaveTextContent('青云宗扩展');
    const scopes = screen.getByRole('group', { name: 'Search in' });
    expect(within(scopes).getByRole('button', { name: 'Items 2' })).toBeInTheDocument();
    expect(within(scopes).getByRole('button', { name: 'Groups 1' })).toBeInTheDocument();

    fireEvent.click(within(scopes).getByRole('button', { name: 'Groups 1' }));
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1);
    fireEvent.click(within(scopes).getByRole('button', { name: 'All 3' }));

    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(within(screen.getByRole('listbox')).getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(mapTitle()).toHaveTextContent('Overview青云宗扩展');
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
    const field = screen.getByRole('combobox', { name: 'Search items, groups and entries' });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '势力' } });
    const results = await screen.findByRole('listbox', { name: 'Search results' });
    expect(within(results).getByRole('group', { name: 'Entries' })).toHaveTextContent('宗门势力表');
    expect(within(results).getByRole('group', { name: 'Entries' })).toHaveTextContent('in 宗门系统');
  });

  it('says when nothing matches', () => {
    renderWorkbench();
    const field = screen.getByRole('combobox', { name: 'Search items, groups and entries' });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: 'zzz' } });
    expect(screen.getByText('No matches for “zzz”')).toBeInTheDocument();
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});

describe('ConfigurationWorkbench checks', () => {
  it('names the impact on grouped dependents and runs the existing conflict action', async () => {
    const { props } = renderWorkbench();
    fireEvent.click(screen.getByRole('button', { name: 'Verdict' }));
    expect(screen.getByRole('tab', { name: 'Checks' })).toHaveAttribute('aria-selected', 'true');
    const affected = screen.getByRole('region', { name: /^Resolve first · \d+$/u });
    expect(affected).toHaveTextContent('Impact: 37 items build on 青云宗扩展');
    // Blocking findings carry the error border and their category.
    const finding = within(affected).getByRole('heading', { name: '青云宗扩展' }).closest('article');
    expect(finding).toHaveAttribute('data-sev', 'blocked');
    expect(finding).toHaveTextContent('Dependencies');
    await act(async () => {
      fireEvent.click(within(affected).getByRole('button', { name: 'Cancel installation of 雷劫重制' }));
    });
    expect(props.setPackageIntent).toHaveBeenCalledWith(ids.leijie.slice('package:'.length), { operation: 'clear' });
  });
});

describe('ConfigurationWorkbench inspector', () => {
  it('heads an item with its identity block, a note on what it needs and ranged relations', () => {
    renderWorkbench();
    fireEvent.click(within(map()).getByRole('button', { name: /^青云宗扩展, MOD, / }));
    const inspector = screen.getByRole('region', { name: 'Inspector' });
    const title = within(inspector).getByRole('heading', { level: 3, name: /^青云宗扩展/u });
    expect(title).toHaveAccessibleName(/^青云宗扩展 MOD v\d/u);
    expect(within(inspector).getAllByRole('heading', { name: /青云宗扩展/u })).toHaveLength(1);
    expect(title.parentElement).toHaveTextContent(/Publisher pub_v1_\S+ · mod:pub_v1_/u);

    const note = within(inspector).getAllByRole('status').find((element) => element.textContent?.includes('Impact'));
    expect(note).toHaveAttribute('data-tone', 'danger');

    const relations = within(inspector).getByRole('region', { name: 'Relations' });
    // Requirements show their declared range; dependents the overview folds read as their group.
    expect(within(relations).getByRole('button', { name: '宗门系统 ^1.0.0' })).toBeInTheDocument();
    const group = within(relations).getByRole('button', { name: '36 MODs build on 青云宗扩展' });
    expect(group).toHaveAttribute('data-tone', 'group');
    fireEvent.click(group);
    expect(screen.getByRole('dialog', { name: '36 MODs' })).toBeInTheDocument();
  });

  it('takes a note’s way to Checks', () => {
    renderWorkbench();
    fireEvent.click(within(map()).getByRole('button', { name: /^青云宗扩展, MOD, / }));
    fireEvent.click(screen.getByRole('button', { name: 'Show in Checks' }));
    expect(screen.getByRole('tab', { name: /^Checks/u })).toHaveAttribute('aria-selected', 'true');
  });

  it('always draws Undo and Reset all under the adjustments, off with nothing to undo', () => {
    const { unmount } = renderWorkbench({ diff: adjustedDiff });
    fireEvent.mouseDown(screen.getByRole('tab', { name: /^Adjustments/u }));
    fireEvent.click(screen.getByRole('tab', { name: /^Adjustments/u }));
    expect(screen.getByText('4 adjustments · 14 entries. Nothing is written until you save the file.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset all' })).toBeDisabled();
    unmount();

    const { props } = renderWorkbench({ diff: adjustedDiff, undoDepth: 2, surface: 'tavern' });
    fireEvent.mouseDown(screen.getByRole('tab', { name: /^Adjustments/u }));
    fireEvent.click(screen.getByRole('tab', { name: /^Adjustments/u }));
    expect(screen.getByText('4 adjustments · 14 entries. Nothing is written until you confirm.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo · 2 steps' }));
    expect(props.onUndo).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Reset all' })).toBeEnabled();
  });
});

describe('ConfigurationWorkbench on a phone', () => {
  function renderPhone(overrides: Partial<ConfigurationWorkbenchProps> = {}) {
    let controls: Parameters<NonNullable<ConfigurationWorkbenchProps['phoneChrome']>>[0] | null = null;
    const rendered = renderWorkbench({
      layout: 'phone',
      phoneChrome: (value) => {
        controls = value;
        return null;
      },
      checksActions: <button type="button">Auto-resolve</button>,
      ...overrides,
    });
    return { ...rendered, controls: () => controls! };
  }

  it('draws the map under one row of Search and Browse, without the desktop panels', () => {
    const { controls } = renderPhone();
    expect(screen.getByRole('button', { name: 'Search 312 items and entries' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Browse' })).toHaveAttribute('aria-expanded', 'false');
    expect(within(map()).getByRole('button', { name: '182 MODs need only 道源核心, group' })).toBeInTheDocument();
    // The status line and find row stand in for the map's head and stats; the legend opens from the ⋯ menu.
    expect(screen.queryByText('312 items in 15 nodes · 3 requiring action')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Legend' })).not.toBeInTheDocument();
    // No view controls on the canvas: Fit view is the shell's float action while no sheet is open.
    expect(screen.queryByRole('group', { name: 'View controls' })).not.toBeInTheDocument();
    expect(controls().fitView).toBeTypeOf('function');
    expect(screen.queryByRole('complementary', { name: 'Browse' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Inspector' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('raises an item at half height, pulls it up, and closes back to the overview', () => {
    renderPhone();
    fireEvent.click(within(map()).getByRole('button', { name: /^青云宗扩展, MOD, / }));
    const sheet = screen.getByRole('dialog', { name: '青云宗扩展' });
    expect(sheet).toHaveAttribute('data-size', 'half');
    expect(within(sheet).getByRole('region', { name: 'Relations' })).toBeInTheDocument();
    // Focus redraws the neighbourhood.
    expect(screen.getByText(/^青云宗扩展 · \d+ of 312 shown$/)).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Raise the sheet to show entries' }));
    expect(sheet).toHaveAttribute('data-size', 'full');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close 青云宗扩展' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(/of 312 shown$/)).not.toBeInTheDocument();
  });

  it('shows a group’s breakdown, whose Open list opens its windowed list', () => {
    renderPhone();
    fireEvent.click(within(map()).getByRole('button', { name: '182 MODs need only 道源核心, group' }));
    const sheet = screen.getByRole('dialog', { name: '182 MODs need only 道源核心' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Open list' }));
    const list = screen.getByRole('region', { name: '182 MODs' });
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(0);
  });

  it('opens category tiles from Browse, a tile’s list, and goes back to Browse', () => {
    renderPhone();
    fireEvent.click(screen.getByRole('button', { name: 'Browse' }));
    const browse = screen.getByRole('dialog', { name: 'Browse' });
    fireEvent.click(within(browse).getByRole('button', { name: 'MOD, 247' }));
    expect(within(screen.getByRole('dialog', { name: 'Browse' })).getByRole('region', { name: 'MOD' })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Browse' })).getByRole('button', { name: 'Browse' }));
    expect(within(screen.getByRole('dialog', { name: 'Browse' })).getByRole('button', { name: 'MOD, 247' })).toBeInTheDocument();
  });

  it('opens Checks and Adjustments from the status line with the actions in their header', () => {
    const { controls } = renderPhone({ undoDepth: 2 });
    act(() => controls().openChecks());
    const sheet = screen.getByRole('dialog', { name: 'Checks and adjustments' });
    expect(within(sheet).getByRole('button', { name: 'Auto-resolve' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: /^Checks · / })).toHaveAttribute('aria-pressed', 'true');
    expect(within(sheet).queryByRole('button', { name: /^Undo/u })).not.toBeInTheDocument();
    // A sheet takes Fit view out of the float slot.
    expect(controls().fitView).toBeNull();
    fireEvent.click(within(sheet).getByRole('button', { name: /^Adjustments · / }));
    expect(within(sheet).getByRole('button', { name: /^Adjustments · / })).toHaveAttribute('aria-pressed', 'true');
    // Each tab has its own actions: Undo and Reset all over Adjustments, Auto-resolve over Checks.
    expect(within(sheet).queryByRole('button', { name: 'Auto-resolve' })).not.toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Undo · 2 steps' })).toBeEnabled();
    expect(within(sheet).getByRole('button', { name: 'Reset all' })).toBeEnabled();
  });

  it('heads an item’s sheet with its identity and keeps the status line in the body', () => {
    renderPhone();
    fireEvent.click(within(map()).getByRole('button', { name: /^青云宗扩展, MOD, / }));
    const sheet = screen.getByRole('dialog', { name: '青云宗扩展' });
    expect(within(sheet).getByRole('heading', { name: '青云宗扩展' }).parentElement).toHaveTextContent('青云宗扩展MOD');
    expect(sheet).toHaveTextContent(/v\d+\.\d+\.\d+ · Publisher pub_v1_/u);
    expect(within(sheet).getAllByRole('heading', { name: /青云宗扩展/u })).toHaveLength(1);
    expect(within(sheet).getByRole('button', { name: 'Close 青云宗扩展' })).toBeInTheDocument();
  });

  it('lists a category in two-line rows with every chip, and Checks cards focus on the map', () => {
    const { controls } = renderPhone();
    fireEvent.click(screen.getByRole('button', { name: 'Browse' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Browse' })).getByRole('button', { name: 'MOD, 247' }));
    const list = screen.getByRole('region', { name: 'MOD' });
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent(/MOD · Publisher .+ · /u);
    expect(within(list).getByRole('searchbox', { name: 'Filter MOD' })).toHaveAttribute('placeholder', 'Filter 247 MOD');
    const chips = within(list).getByRole('group', { name: 'Show' });
    expect(within(chips).getAllByRole('button')).toHaveLength(4);
    expect(list).toHaveTextContent(/of 247 · more load as you scroll/u);

    act(() => controls().openChecks());
    const sheet = screen.getByRole('dialog', { name: 'Checks and adjustments' });
    fireEvent.click(within(sheet).getAllByRole('button', { name: 'Focus on map' })[0]!);
    expect(screen.queryByRole('dialog', { name: 'Checks and adjustments' })).not.toBeInTheDocument();
  });

  it('hands search to the top bar, lists results under it and focuses the picked item', async () => {
    const { controls } = renderPhone();
    expect(controls().search).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Search 312 items and entries' }));
    // The find row gives way; the shell's field drives the query.
    expect(screen.queryByRole('button', { name: 'Search 312 items and entries' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(controls().search).toMatchObject({ label: 'Search items, groups and entries', value: '' });
    act(() => controls().search!.onValueChange('青云'));
    const results = screen.getByRole('listbox', { name: 'Search results' });
    expect(within(results).getAllByRole('option')[0]!.firstElementChild).toHaveAttribute('data-tone', 'action');
    fireEvent.click(within(results).getAllByRole('option', { name: /青云宗扩展/ })[0]!);
    expect(await screen.findByRole('dialog', { name: '青云宗扩展' })).toBeInTheDocument();
    expect(controls().search).toBeNull();
  });

  it('closes search from the top bar’s Cancel', () => {
    const { controls } = renderPhone();
    fireEvent.click(screen.getByRole('button', { name: 'Search 312 items and entries' }));
    act(() => controls().search!.onCancel());
    expect(controls().search).toBeNull();
    expect(screen.getByRole('button', { name: 'Search 312 items and entries' })).toBeInTheDocument();
  });

  it('says Connecting before the Tavern session is up', () => {
    renderPhone({ hasCard: false, graph: empty.graph, surface: 'tavern', tavernConnecting: true });
    expect(screen.getByRole('heading', { name: 'Connecting' })).toBeInTheDocument();
    expect(screen.getByText('Workshop reads the character open in SillyTavern. Nothing is written to it until you confirm a save.')).toBeInTheDocument();
  });

  it('opens the legend from the page menu’s control', () => {
    const { controls } = renderPhone();
    expect(controls().legendOpen).toBe(false);
    act(() => controls().setLegendOpen(true));
    expect(screen.getByRole('dialog', { name: 'Legend' })).toBeInTheDocument();
    expect(controls().legendOpen).toBe(true);
  });
});
