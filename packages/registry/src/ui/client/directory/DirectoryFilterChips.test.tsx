/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';

import { DirectoryFilterChips } from './DirectoryFilterChips';

function controls(query: { query: string | null; type: 'all' | 'dlc' | 'mod'; tag: 'story' | 'character' | null }) {
  return { query, setQuery: vi.fn(), setType: vi.fn(), setTag: vi.fn() };
}

describe('DirectoryFilterChips', () => {
  afterEach(() => { act(() => setClientLocale('en')); });

  it('renders nothing while no type, theme or search filter is active', () => {
    render(<DirectoryFilterChips {...controls({ query: null, type: 'all', tag: null })} />);
    expect(screen.queryByRole('group', { name: "Active filters" })).not.toBeInTheDocument();
  });

  it('removes each filter on its own and clears all of them together', () => {
    const props = controls({ query: 'sword', type: 'dlc', tag: 'story' });
    render(<DirectoryFilterChips {...props} />);
    const chips = within(screen.getByRole('group', { name: "Active filters" }));

    fireEvent.click(chips.getByRole('button', { name: "Remove filter: DLC" }));
    expect(props.setType).toHaveBeenCalledWith('all');
    fireEvent.click(chips.getByRole('button', { name: "Remove filter: Story" }));
    expect(props.setTag).toHaveBeenCalledWith(null);
    fireEvent.click(chips.getByRole('button', { name: "Remove filter: “sword”" }));
    expect(props.setQuery).toHaveBeenCalledWith(null);

    vi.clearAllMocks();
    fireEvent.click(chips.getByRole('button', { name: "Clear all" }));
    expect(props.setQuery).toHaveBeenCalledWith(null);
    expect(props.setType).toHaveBeenCalledWith('all');
    expect(props.setTag).toHaveBeenCalledWith(null);
  });

  it('localizes chip labels and their removal names', () => {
    act(() => setClientLocale('zh'));
    render(<LocaleProvider><DirectoryFilterChips {...controls({ query: null, type: 'mod', tag: 'character' })} /></LocaleProvider>);
    const chips = within(screen.getByRole('group', { name: '当前筛选' }));
    expect(chips.getByRole('button', { name: '移除筛选：MOD' })).toBeInTheDocument();
    expect(chips.getByRole('button', { name: '移除筛选：角色' })).toBeInTheDocument();
    expect(chips.getByRole('button', { name: '清除全部' })).toBeInTheDocument();
  });
});
