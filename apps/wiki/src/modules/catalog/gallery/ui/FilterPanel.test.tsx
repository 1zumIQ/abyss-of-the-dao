import { describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AFFILIATIONS, GENDERS, REALM_TIERS, WORLDS } from '@daoyuan/catalog/character/domain';
import { FilterPanel, VersionControl } from './FilterPanel';

describe('FilterPanel', () => {
  it('names the version select when it participates in a form', () => {
    const { container } = render(
      <form>
        <VersionControl version="v52" onVersionChange={vi.fn()} />
      </form>,
    );

    expect(container.querySelector('select[name="gallery-version"]')).not.toBeNull();
  });

  it('places the ranked sort switch between portrait default and favorites-only', () => {
    const onRankedSortEnabledChange = vi.fn();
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
        rankedSortEnabled={false}
        rankingState="ready"
        onRankedSortEnabledChange={onRankedSortEnabledChange}
        defaultPortraitVariant="male"
        onDefaultPortraitVariantChange={vi.fn()}
        hasPortraitVariants
        version="v52"
        onVersionChange={vi.fn()}
        totalCount={166}
        resultCount={166}
        activeFilterCount={0}
        onResetFilters={vi.fn()}
      />,
    );

    const portraitToggle = screen.getByRole('button', { name: '立绘默认显示男版' });
    const rankedSortToggle = screen.getByRole('switch', { name: '按相关性、本周热度、境界和中文名排序' });
    const favoritesToggle = document.getElementById('toolbar-favorites-only');

    expect(portraitToggle).toHaveTextContent('♂');
    expect(rankedSortToggle).toHaveAttribute('aria-checked', 'false');
    expect(favoritesToggle).not.toBeNull();
    expect(
      portraitToggle.compareDocumentPosition(rankedSortToggle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      rankedSortToggle.compareDocumentPosition(favoritesToggle!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('keeps an unavailable active ranked switch operable for turning off', async () => {
    const user = userEvent.setup();
    const onRankedSortEnabledChange = vi.fn();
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
        rankedSortEnabled
        rankingState="failed"
        onRankedSortEnabledChange={onRankedSortEnabledChange}
        defaultPortraitVariant="male"
        onDefaultPortraitVariantChange={vi.fn()}
        hasPortraitVariants
        version="v52"
        onVersionChange={vi.fn()}
        totalCount={166}
        resultCount={166}
        activeFilterCount={0}
        onResetFilters={vi.fn()}
      />,
    );

    const toggle = screen.getByRole('switch', { name: '按相关性、本周热度、境界和中文名排序' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(toggle).toHaveAttribute('title', '本周热度暂不可用');
    expect(screen.getByText('本周热度暂不可用')).toHaveClass('sr-only');
    expect(toggle).not.toBeDisabled();
    expect(screen.queryByText('1 项筛选')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '重置' })).not.toBeInTheDocument();
    await user.click(toggle);
    expect(onRankedSortEnabledChange).toHaveBeenCalledWith(false);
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
      rankedSortEnabled: false,
      rankingState: 'ready',
      onRankedSortEnabledChange: vi.fn(),
      defaultPortraitVariant: 'male',
      onDefaultPortraitVariantChange: vi.fn(),
      hasPortraitVariants: true,
      version: 'v52',
      onVersionChange: vi.fn(),
      totalCount: 166,
      resultCount: 166,
      activeFilterCount: 0,
      onResetFilters,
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
