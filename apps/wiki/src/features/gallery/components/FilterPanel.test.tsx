import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState, type ComponentProps } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FilterPanel } from "./FilterPanel";
import { VersionControl } from "./VersionControl";

const defaultProps = {
  groups: [],
  favoritesOnly: false, onFavoritesOnlyChange: vi.fn(),
  orderMode: 'discovery', rankingState: 'ready', onOrderModeChange: vi.fn(),
  portraitPreferences: { female: false, special: false }, onPortraitPreferenceChange: vi.fn(),
  hasFemalePortraits: true, hasSpecialPortraits: true,
  totalCount: 166, resultCount: 166, activeFilterCount: 0,
  isCollapsed: false, onCollapsedChange: vi.fn(),
} satisfies ComponentProps<typeof FilterPanel>;

afterEach(() => vi.restoreAllMocks());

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

  it('returns to the top at once under reduced motion', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }) as unknown as MediaQueryList);
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    render(<FilterPanel {...defaultProps} />);

    await user.click(screen.getByRole('button', { name: "Back to top" }));

    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });

  it('submits the selected version when it participates in a form', () => {
    const { container } = render(<form><VersionControl version="v52" onVersionChange={vi.fn()} /></form>);
    expect(new FormData(container.querySelector('form')!).get('gallery-version')).toBe('v52');
    expect(screen.getByRole('button', { name: "Version" })).toBeInTheDocument();
  });

  it('offers three accessible sort modes and ignores the active mode', async () => {
    const user = userEvent.setup();
    const onOrderModeChange = vi.fn();
    render(<FilterPanel {...defaultProps} onOrderModeChange={onOrderModeChange} />);
    const sortControl = screen.getByRole('radiogroup', { name: "Sort order" });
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
    expect(toggle).toHaveAccessibleDescription("Weekly popularity unavailable");
    expect(toggle).not.toBeDisabled();
    await user.click(screen.getByRole('radio', { name: "Random sorting" }));
    expect(onOrderModeChange).toHaveBeenCalledWith('discovery');
  });
});
