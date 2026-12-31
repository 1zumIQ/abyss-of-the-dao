import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState, type ComponentProps } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { useBuiltinFilterGroups } from "./builtin-filter-groups.testing";
import { FilterPanel } from "./FilterPanel";
import { messages } from './messages';
import { VersionControl } from "./VersionControl";

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => translate(messages, 'en', key, parameters);

const defaultProps = {
  groups: [],
  favoritesOnly: false, onFavoritesOnlyChange: vi.fn(),
  orderMode: 'discovery', rankingState: 'ready', onOrderModeChange: vi.fn(),
  portraitPreferences: { female: false, special: false }, onPortraitPreferenceChange: vi.fn(),
  hasFemalePortraits: true, hasSpecialPortraits: true,
  totalCount: 166, resultCount: 166, activeFilters: [], placeNames: [], onReset: vi.fn(),
  isCollapsed: false, onCollapsedChange: vi.fn(),
} satisfies ComponentProps<typeof FilterPanel>;

function BuiltinFilterPanel() {
  return <FilterPanel {...defaultProps} groups={useBuiltinFilterGroups().groups} />;
}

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
    const collapseButton = screen.getByRole('button', { name: t('collapseFilterPanel') });
    expect(collapseButton).toHaveAttribute('aria-expanded', 'true');
    await user.click(collapseButton);
    const expandButton = screen.getByRole('button', { name: t('expandFilterPanel') });
    expect(expandButton).toHaveAttribute('aria-expanded', 'false');
    await user.click(expandButton);
    expect(screen.getByRole('button', { name: t('collapseFilterPanel') })).toHaveAttribute('aria-expanded', 'true');
  });

  it('names what narrows the gallery and resets all of it', async () => {
    const user = userEvent.setup();
    const onReset = vi.fn();
    const { rerender } = render(<FilterPanel {...defaultProps} onReset={onReset} />);
    expect(screen.getByText(t('everyone'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('resetAll') })).not.toBeInTheDocument();
    rerender(<FilterPanel {...defaultProps} activeFilters={['place', 'gender']} placeNames={['蜀山剑门']} onReset={onReset} />);
    expect(screen.getByText(`蜀山剑门${t('listSeparator')}${t('gender')}`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t('resetAll') }));
    expect(onReset).toHaveBeenCalledOnce();
  });

  it('ticks nothing while a group lets everyone pass, and again once the last tick is gone', async () => {
    const user = userEvent.setup();
    render(<BuiltinFilterPanel />);
    const gender = within(screen.getByRole('group', { name: t('gender') }));
    expect(gender.queryByRole('checkbox', { checked: true })).not.toBeInTheDocument();
    await user.click(gender.getByRole('checkbox', { name: '女' }));
    expect(gender.getAllByRole('checkbox', { checked: true })).toHaveLength(1);
    await user.click(gender.getByRole('checkbox', { name: '女' }));
    expect(gender.queryByRole('checkbox', { checked: true })).not.toBeInTheDocument();
  });

  describe('realm seals', () => {
    const realms = () => within(screen.getByRole('group', { name: t('realm') }));
    const seal = (name: string) => realms().getByRole('button', { name });
    const press = (name: string) => fireEvent.pointerDown(seal(name), { button: 0 });
    const cross = (...names: string[]) => names.forEach((name) => fireEvent.pointerEnter(seal(name)));

    it('are marked from the keyboard', async () => {
      const user = userEvent.setup();
      render(<BuiltinFilterPanel />);
      seal('筑基期').focus();
      await user.keyboard('{Enter}');
      expect(seal('筑基期')).toHaveAttribute('aria-pressed', 'true');
    });

    it('are marked by a drag until it ends, and named as a run', () => {
      render(<BuiltinFilterPanel />);
      press('金丹期');
      cross('元婴期', '化神期');
      fireEvent.pointerUp(window);
      cross('炼虚期');
      expect(realms().getAllByRole('button', { pressed: true })).toEqual([seal('金丹期'), seal('元婴期'), seal('化神期')]);
      expect(realms().getByText(t('realmRange', { p0: '金丹期', p1: '化神期' }))).toBeInTheDocument();
    });

    it('are let go of by a drag that starts on a marked one', () => {
      render(<BuiltinFilterPanel />);
      press('金丹期');
      cross('元婴期', '化神期');
      fireEvent.pointerUp(window);
      press('元婴期');
      cross('化神期');
      expect(realms().getAllByRole('button', { pressed: true })).toEqual([seal('金丹期')]);
    });
  });

  it('searches sects, and clears the search with the ticks', async () => {
    const user = userEvent.setup();
    render(<BuiltinFilterPanel />);
    const sects = within(screen.getByRole('group', { name: t('affiliation') }));
    const every = sects.getAllByRole('checkbox').length;
    await user.type(sects.getByRole('searchbox'), '广寒');
    await user.click(sects.getByRole('checkbox'));
    expect(sects.getByRole('checkbox', { name: '广寒宫' })).toBeChecked();
    await user.click(sects.getByRole('button', { name: t('clearFactions') }));
    expect(sects.getAllByRole('checkbox')).toHaveLength(every);
    expect(sects.queryByRole('checkbox', { checked: true })).not.toBeInTheDocument();
    expect(sects.getByRole('searchbox')).toHaveFocus();
  });

  it('hides the sects and disables the realms of a world that is not chosen', async () => {
    const user = userEvent.setup();
    render(<BuiltinFilterPanel />);
    await user.click(within(screen.getByRole('group', { name: t('world') })).getByRole('checkbox', { name: '仙界' }));
    expect(screen.getByRole('button', { name: '金丹期' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '真仙境' })).toBeEnabled();
    expect(screen.queryByRole('checkbox', { name: '蜀山剑门' })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '天庭' })).toBeInTheDocument();
  });

  it('submits the selected version when it participates in a form', () => {
    const { container } = render(<form><VersionControl version="v52" onVersionChange={vi.fn()} /></form>);
    expect(new FormData(container.querySelector('form')!).get('gallery-version')).toBe('v52');
    expect(screen.getByRole('button', { name: t('version') })).toBeInTheDocument();
  });

  it('offers three accessible sort modes and ignores the active mode', async () => {
    const user = userEvent.setup();
    const onOrderModeChange = vi.fn();
    render(<FilterPanel {...defaultProps} onOrderModeChange={onOrderModeChange} />);
    const sortControl = screen.getByRole('radiogroup', { name: t('characterSortOrder') });
    const legacy = within(sortControl).getByRole('radio', { name: t('traditionalSorting') });
    const discovery = within(sortControl).getByRole('radio', { name: t('randomSorting') });
    const ranked = within(sortControl).getByRole('radio', { name: t('weeklyPopularitySorting') });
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
    const toggle = screen.getByRole('radio', { name: t('weeklyPopularitySorting') });
    expect(toggle).toBeChecked();
    expect(toggle).toHaveAccessibleDescription(t('weeklyPopularityUnavailable'));
    expect(toggle).not.toBeDisabled();
    await user.click(screen.getByRole('radio', { name: t('randomSorting') }));
    expect(onOrderModeChange).toHaveBeenCalledWith('discovery');
  });
});
