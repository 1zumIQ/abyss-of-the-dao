import { describe, expect, it, vi } from 'vitest';
import { useState, type ComponentProps } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AFFILIATIONS, GENDERS, REALM_TIERS, WORLDS } from '@daoyuan/content/character/domain';
import { FilterPanel } from "./FilterPanel";
import { VersionControl } from "./VersionControl";

const defaultProps = {
  genders: new Set(GENDERS), onGendersChange: vi.fn(),
  worlds: new Set(WORLDS), onWorldsChange: vi.fn(),
  realms: new Set(REALM_TIERS), onRealmsChange: vi.fn(),
  affiliations: new Set(AFFILIATIONS), onAffiliationsChange: vi.fn(),
  favoritesOnly: false, onFavoritesOnlyChange: vi.fn(),
  orderMode: 'discovery', rankingState: 'ready', onOrderModeChange: vi.fn(),
  portraitPreferences: { female: false, special: false }, onPortraitPreferenceChange: vi.fn(),
  hasFemalePortraits: true, hasSpecialPortraits: true,
  totalCount: 166, resultCount: 166, activeFilterCount: 0,
  isCollapsed: false, onCollapsedChange: vi.fn(),
} satisfies ComponentProps<typeof FilterPanel>;

describe('FilterPanel', () => {
  it('reports collapsed and expanded state through the desktop control', async () => {
    const user = userEvent.setup();
    function CollapsibleFilterPanel() {
      const [isCollapsed, setIsCollapsed] = useState(false);
      return <FilterPanel {...defaultProps}
        isCollapsed={isCollapsed} onCollapsedChange={setIsCollapsed} />;
    }
    render(<CollapsibleFilterPanel />);
    const collapseButton = screen.getByRole('button', { name: "Collapse filter panel" });
    expect(collapseButton).toHaveAttribute('aria-expanded', 'true');
    await user.click(collapseButton);
    const expandButton = screen.getByRole('button', { name: "Expand filter panel" });
    expect(expandButton).toHaveAttribute('aria-expanded', 'false');
    await user.click(expandButton);
    expect(screen.getByRole('button', { name: "Collapse filter panel" })).toHaveAttribute('aria-expanded', 'true');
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
    await user.click(screen.getByRole('radio', { name: "Random sorting" }));
    expect(onOrderModeChange).toHaveBeenCalledWith('discovery');
  });
});
