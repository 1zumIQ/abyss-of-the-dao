import { describe, expect, it, vi } from 'vitest';
import { useState, type ComponentProps } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AFFILIATIONS, GENDERS, REALM_TIERS, WORLDS } from '@daoyuan/catalog/character/domain';
import { FilterPanel } from './FilterPanel';
import { VersionControl } from './VersionControl';

describe('FilterPanel', () => {
  it('collapses the desktop panel without losing the current search', async () => {
    const user = userEvent.setup();

    function CollapsibleFilterPanel() {
      const [query, setQuery] = useState('');
      const [isCollapsed, setIsCollapsed] = useState(false);

      return (
        <FilterPanel
          query={query}
          onQueryChange={setQuery}
          genders={new Set(GENDERS)}
          onGendersChange={vi.fn()}
          worlds={new Set(WORLDS)}
          onWorldsChange={vi.fn()}
          realms={new Set(REALM_TIERS)}
          onRealmsChange={vi.fn()}
          affiliations={new Set(AFFILIATIONS)}
          onAffiliationsChange={vi.fn()}
          favoritesOnly={false}
          onFavoritesOnlyChange={vi.fn()}
          orderMode="discovery"
          rankingState="ready"
          onOrderModeChange={vi.fn()}
          portraitPreferences={{ female: false, special: false }}
          onPortraitPreferenceChange={vi.fn()}
          hasFemalePortraits
          hasSpecialPortraits
          totalCount={166}
          resultCount={166}
          activeFilterCount={0}
          onResetFilters={vi.fn()}
          isCollapsed={isCollapsed}
          onCollapsedChange={setIsCollapsed}
        />
      );
    }

    render(<CollapsibleFilterPanel />);

    await user.type(screen.getByRole('searchbox', { name: '搜索人物' }), '林');

    const collapseButton = screen.getByRole('button', { name: '收起筛选栏' });
    expect(collapseButton).toHaveAttribute('aria-expanded', 'true');
    expect(collapseButton).toHaveAttribute('aria-controls', 'gallery-filter-panel');

    await user.click(collapseButton);

    const expandButton = screen.getByRole('button', { name: '展开筛选栏' });
    expect(expandButton).toHaveAttribute('aria-expanded', 'false');

    await user.click(expandButton);

    expect(screen.getByRole('button', { name: '收起筛选栏' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByRole('searchbox', { name: '搜索人物' })).toHaveValue('林');
  });

  it('names the version select when it participates in a form', () => {
    const { container } = render(
      <form>
        <VersionControl version="v52" onVersionChange={vi.fn()} />
      </form>,
    );

    expect(container.querySelector('select[name="gallery-version"]')).not.toBeNull();
  });

  it('renders an icon-only three-way sort control and ignores the active mode', async () => {
    const user = userEvent.setup();
    const onOrderModeChange = vi.fn();
    render(
      <FilterPanel
        query=""
        onQueryChange={vi.fn()}
        genders={new Set(GENDERS)}
        onGendersChange={vi.fn()}
        worlds={new Set(WORLDS)}
        onWorldsChange={vi.fn()}
        realms={new Set(REALM_TIERS)}
        onRealmsChange={vi.fn()}
        affiliations={new Set(AFFILIATIONS)}
        onAffiliationsChange={vi.fn()}
        favoritesOnly={false}
        onFavoritesOnlyChange={vi.fn()}
        orderMode="discovery"
        rankingState="ready"
        onOrderModeChange={onOrderModeChange}
        portraitPreferences={{ female: false, special: false }}
        onPortraitPreferenceChange={vi.fn()}
        hasFemalePortraits
        hasSpecialPortraits
        totalCount={166}
        resultCount={166}
        activeFilterCount={0}
        onResetFilters={vi.fn()}
        isCollapsed={false}
        onCollapsedChange={vi.fn()}
      />,
    );

    const sortControl = screen.getByRole('group', { name: '人物排序方式' });
    const legacy = within(sortControl).getByRole('radio', { name: '传统排序' });
    const discovery = within(sortControl).getByRole('radio', { name: '随机排序' });
    const ranked = within(sortControl).getByRole('radio', { name: '热度周榜排序' });
    const portraitToggle = screen.getByRole('button', { name: '切换到女版立绘' });

    expect(portraitToggle).toHaveTextContent('♂');
    expect(sortControl).not.toHaveTextContent(/传统|随机|周榜/);
    expect(legacy).toHaveAttribute('aria-checked', 'false');
    expect(discovery).toHaveAttribute('aria-checked', 'true');
    expect(ranked).toHaveAttribute('aria-checked', 'false');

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
    render(
      <FilterPanel
        query=""
        onQueryChange={vi.fn()}
        genders={new Set(GENDERS)}
        onGendersChange={vi.fn()}
        worlds={new Set(WORLDS)}
        onWorldsChange={vi.fn()}
        realms={new Set(REALM_TIERS)}
        onRealmsChange={vi.fn()}
        affiliations={new Set(AFFILIATIONS)}
        onAffiliationsChange={vi.fn()}
        favoritesOnly={false}
        onFavoritesOnlyChange={vi.fn()}
        orderMode="ranked"
        rankingState="failed"
        onOrderModeChange={onOrderModeChange}
        portraitPreferences={{ female: false, special: false }}
        onPortraitPreferenceChange={vi.fn()}
        hasFemalePortraits
        hasSpecialPortraits
        totalCount={166}
        resultCount={166}
        activeFilterCount={0}
        onResetFilters={vi.fn()}
        isCollapsed={false}
        onCollapsedChange={vi.fn()}
      />,
    );

    const toggle = screen.getByRole('radio', { name: '热度周榜排序' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(toggle).toHaveAttribute('title', '本周热度暂不可用');
    expect(screen.getByText('本周热度暂不可用')).toHaveClass('sr-only');
    expect(toggle).not.toBeDisabled();
    expect(screen.queryByText('1 项筛选')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '重置' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: '随机排序' }));
    expect(onOrderModeChange).toHaveBeenCalledWith('discovery');

    await user.click(screen.getByRole('button', { name: '筛选' }));
    expect(screen.getByRole('button', { name: '重置条件' })).toBeDisabled();
  });

  it('embeds reset at the end of search only when search or filters are active', async () => {
    const user = userEvent.setup();
    const onResetFilters = vi.fn();
    const defaultProps = {
      query: '',
      onQueryChange: vi.fn(),
      genders: new Set(GENDERS),
      onGendersChange: vi.fn(),
      worlds: new Set(WORLDS),
      onWorldsChange: vi.fn(),
      realms: new Set(REALM_TIERS),
      onRealmsChange: vi.fn(),
      affiliations: new Set(AFFILIATIONS),
      onAffiliationsChange: vi.fn(),
      favoritesOnly: false,
      onFavoritesOnlyChange: vi.fn(),
      orderMode: 'discovery',
      rankingState: 'ready',
      onOrderModeChange: vi.fn(),
      portraitPreferences: { female: false, special: false },
      onPortraitPreferenceChange: vi.fn(),
      hasFemalePortraits: true,
      hasSpecialPortraits: true,
      totalCount: 166,
      resultCount: 166,
      activeFilterCount: 0,
      onResetFilters,
      isCollapsed: false,
      onCollapsedChange: vi.fn(),
    } satisfies ComponentProps<typeof FilterPanel>;
    const { rerender } = render(<FilterPanel {...defaultProps} />);

    expect(screen.queryByRole('button', { name: '重置' })).not.toBeInTheDocument();

    rerender(<FilterPanel {...defaultProps} query="林" resultCount={1} activeFilterCount={1} />);

    const searchbox = screen.getByRole('searchbox', { name: '搜索人物' });
    expect(searchbox).toHaveAttribute('id', 'character-search');
    const searchGroup = searchbox.closest('[data-slot="input-group"]');
    expect(searchGroup).not.toBeNull();

    const resetButton = within(searchGroup as HTMLElement).getByRole('button', { name: '重置' });
    expect(resetButton.closest('[data-align="inline-end"]')).not.toBeNull();

    await user.click(resetButton);
    expect(onResetFilters).toHaveBeenCalledTimes(1);

    rerender(<FilterPanel {...defaultProps} favoritesOnly resultCount={2} activeFilterCount={1} />);
    expect(within(searchGroup as HTMLElement).getByRole('button', { name: '重置' })).toBeInTheDocument();
  });
});
