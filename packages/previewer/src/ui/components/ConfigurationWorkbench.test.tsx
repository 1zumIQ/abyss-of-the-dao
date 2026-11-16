/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';

import {
  configurationTestIds as ids,
  heavyConfigurationGraph,
} from '@daoyuan/previewer/testing/configuration-overview-fixture';
import { ConfigurationWorkbench, type ConfigurationWorkbenchProps } from './ConfigurationWorkbench';

const empty = createEmptyLocalPreviewProjectionV1();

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
    expect(screen.getByRole('region', { name: 'In this group' })).toHaveTextContent('Partly enabled6');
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

  it('shows the empty rail before a card is read', () => {
    renderWorkbench({ hasCard: false, graph: empty.graph });
    expect(screen.getByText('Categories, counts and search appear after a character card is read.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Select a character card' })).toBeInTheDocument();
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
    const affected = screen.getByRole('region', { name: 'In the graph' });
    expect(affected).toHaveTextContent('Impact: 37 items build on 青云宗扩展');
    await act(async () => {
      fireEvent.click(within(affected).getByRole('button', { name: 'Cancel installation of 雷劫重制' }));
    });
    expect(props.setPackageIntent).toHaveBeenCalledWith(ids.leijie.slice('package:'.length), { operation: 'clear' });
  });
});
