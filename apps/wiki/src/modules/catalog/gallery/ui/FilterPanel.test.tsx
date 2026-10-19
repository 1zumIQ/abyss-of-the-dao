import { describe, expect, it, vi } from 'vitest';
import { useState, type ComponentProps } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AFFILIATIONS, GENDERS, REALM_TIERS, WORLDS } from '@daoyuan/catalog/character/domain';
import { FilterPanel } from './FilterPanel';
import { VersionControl } from './VersionControl';

const defaultProps = {
  query: '', onQueryChange: vi.fn(),
  genders: new Set(GENDERS), onGendersChange: vi.fn(),
  worlds: new Set(WORLDS), onWorldsChange: vi.fn(),
  realms: new Set(REALM_TIERS), onRealmsChange: vi.fn(),
  affiliations: new Set(AFFILIATIONS), onAffiliationsChange: vi.fn(),
  favoritesOnly: false, onFavoritesOnlyChange: vi.fn(),
  orderMode: 'discovery', rankingState: 'ready', onOrderModeChange: vi.fn(),
  portraitPreferences: { female: false, special: false }, onPortraitPreferenceChange: vi.fn(),
  hasFemalePortraits: true, hasSpecialPortraits: true,
  totalCount: 166, resultCount: 166, activeFilterCount: 0,
  onResetFilters: vi.fn(), isCollapsed: false, onCollapsedChange: vi.fn(),
} satisfies ComponentProps<typeof FilterPanel>;

describe('FilterPanel', () => {
  it('collapses the desktop panel without losing the current search', async () => {
    const user = userEvent.setup();
    function CollapsibleFilterPanel() {
      const [query, setQuery] = useState('');
      const [isCollapsed, setIsCollapsed] = useState(false);
      return <FilterPanel {...defaultProps} query={query} onQueryChange={setQuery}
        isCollapsed={isCollapsed} onCollapsedChange={setIsCollapsed} />;
    }
    render(<CollapsibleFilterPanel />);
    await user.type(screen.getByRole('searchbox', { name: "Search characters" }), '林');
    const collapseButton = screen.getByRole('button', { name: "Collapse filter panel" });
    expect(collapseButton).toHaveAttribute('aria-expanded', 'true');
    await user.click(collapseButton);
    const expandButton = screen.getByRole('button', { name: "Expand filter panel" });
    expect(expandButton).toHaveAttribute('aria-expanded', 'false');
    await user.click(expandButton);
    expect(screen.getByRole('button', { name: "Collapse filter panel" })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('searchbox', { name: "Search characters" })).toHaveValue('林');
  });

  it('submits the selected version when it participates in a form', () => {
    const { container } = render(<form><VersionControl version="v52" onVersionChange={vi.fn()} /></form>);
    expect(new FormData(container.querySelector('form')!).get('gallery-version')).toBe('v52');
    expect(screen.getByRole('combobox', { name: "Version" })).toBeInTheDocument();
  });

  it('offers three accessible sort modes and ignores the active mode', async () => {
    const user = userEvent.setup();
    const onOrderModeChange = vi.fn();
    render(<FilterPanel {...defaultProps} onOrderModeChange={onOrderModeChange} />);
    const sortControl = screen.getByRole('group', { name: "Character sort order" });
    const legacy = within(sortControl).getByRole('radio', { name: "Traditional sorting" });
    const discovery = within(sortControl).getByRole('radio', { name: "Random sorting" });
    const ranked = within(sortControl).getByRole('radio', { name: "Weekly popularity sorting" });
    expect(legacy).not.toBeChecked();
    expect(discovery).toBeChecked();
    expect(ranked).not.toBeChecked();
    await user.click(discovery);
    expect(onOrderModeChange).not.toHaveBeenCalled();
    await user.click(legacy);
    await user.click(ranked);
    expect(onOrderModeChange).toHaveBeenNthCalledWith(1, 'legacy');
    expect(onOrderModeChange).toHaveBeenNthCalledWith(2, 'ranked');
  });

  it('keeps an unavailable active weekly segment operable for switching away', async () => {
    const user = userEvent.setup();
    const onOrderModeChange = vi.fn();
    render(<FilterPanel {...defaultProps} orderMode="ranked" rankingState="failed"
      onOrderModeChange={onOrderModeChange} />);
    const toggle = screen.getByRole('radio', { name: "Weekly popularity sorting" });
    expect(toggle).toBeChecked();
    expect(toggle).toHaveAccessibleDescription("This week’s popularity is currently unavailable");
    expect(toggle).not.toBeDisabled();
    expect(screen.queryByRole('button', { name: "Reset" })).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: "Random sorting" }));
    expect(onOrderModeChange).toHaveBeenCalledWith('discovery');
    await user.click(screen.getByRole('button', { name: "Filter" }));
    expect(screen.getByRole('button', { name: "Reset conditions" })).toBeDisabled();
  });

  it('offers reset only when search or filters are active', async () => {
    const user = userEvent.setup();
    const onResetFilters = vi.fn();
    const { rerender } = render(<FilterPanel {...defaultProps} onResetFilters={onResetFilters} />);
    expect(screen.queryByRole('button', { name: "Reset" })).not.toBeInTheDocument();
    rerender(<FilterPanel {...defaultProps} onResetFilters={onResetFilters}
      query="林" resultCount={1} activeFilterCount={1} />);
    expect(screen.getByRole('searchbox', { name: "Search characters" })).toHaveValue('林');
    await user.click(screen.getByRole('button', { name: "Reset" }));
    expect(onResetFilters).toHaveBeenCalledOnce();
    rerender(<FilterPanel {...defaultProps} favoritesOnly resultCount={2} activeFilterCount={1} />);
    expect(screen.getByRole('button', { name: "Reset" })).toBeInTheDocument();
  });
});
