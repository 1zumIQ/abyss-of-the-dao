import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AFFILIATIONS, GENDERS, REALM_TIERS, WORLDS } from '../domain/character';
import { FilterPanel } from './FilterPanel';

describe('FilterPanel', () => {
  it('places the weekly sort switch between portrait default and favorites-only', () => {
    const onWeeklySortEnabledChange = jest.fn();
    render(
      <FilterPanel
        query=""
        onQueryChange={jest.fn()}
        genders={new Set(GENDERS)}
        onGendersChange={jest.fn()}
        worlds={new Set(WORLDS)}
        onWorldsChange={jest.fn()}
        realms={new Set(REALM_TIERS)}
        onRealmsChange={jest.fn()}
        affiliations={new Set(AFFILIATIONS)}
        onAffiliationsChange={jest.fn()}
        favoritesOnly={false}
        onFavoritesOnlyChange={jest.fn()}
        weeklySortEnabled={false}
        weeklySortState="ready"
        onWeeklySortEnabledChange={onWeeklySortEnabledChange}
        defaultPortraitVariant="male"
        onDefaultPortraitVariantChange={jest.fn()}
        hasPortraitVariants
        version="v52"
        onVersionChange={jest.fn()}
        totalCount={166}
        resultCount={166}
        onResetFilters={jest.fn()}
      />,
    );

    const portraitToggle = screen.getByRole('button', { name: '立绘默认显示男版' });
    const weeklySortToggle = screen.getByRole('switch', { name: '按本周热度排序' });
    const favoritesToggle = document.getElementById('toolbar-favorites-only');

    expect(portraitToggle).toHaveTextContent('♂');
    expect(weeklySortToggle).toHaveAttribute('aria-checked', 'false');
    expect(favoritesToggle).not.toBeNull();
    expect(
      portraitToggle.compareDocumentPosition(weeklySortToggle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      weeklySortToggle.compareDocumentPosition(favoritesToggle!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('keeps an unavailable active weekly switch operable for turning off', async () => {
    const user = userEvent.setup();
    const onWeeklySortEnabledChange = jest.fn();
    render(
      <FilterPanel
        query=""
        onQueryChange={jest.fn()}
        genders={new Set(GENDERS)}
        onGendersChange={jest.fn()}
        worlds={new Set(WORLDS)}
        onWorldsChange={jest.fn()}
        realms={new Set(REALM_TIERS)}
        onRealmsChange={jest.fn()}
        affiliations={new Set(AFFILIATIONS)}
        onAffiliationsChange={jest.fn()}
        favoritesOnly={false}
        onFavoritesOnlyChange={jest.fn()}
        weeklySortEnabled
        weeklySortState="failed"
        onWeeklySortEnabledChange={onWeeklySortEnabledChange}
        defaultPortraitVariant="male"
        onDefaultPortraitVariantChange={jest.fn()}
        hasPortraitVariants
        version="v52"
        onVersionChange={jest.fn()}
        totalCount={166}
        resultCount={166}
        onResetFilters={jest.fn()}
      />,
    );

    const toggle = screen.getByRole('switch', { name: '按本周热度排序' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(toggle).toHaveAttribute('title', '本周热度暂不可用');
    expect(screen.getByText('本周热度暂不可用')).toHaveClass('sr-only');
    expect(toggle).not.toBeDisabled();
    expect(screen.queryByText('1 项筛选')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重置' })).not.toBeDisabled();
    await user.click(toggle);
    expect(onWeeklySortEnabledChange).toHaveBeenCalledWith(false);
  });
});
