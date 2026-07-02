import { render, screen } from '@testing-library/react';
import { AFFILIATIONS, GENDERS, REALM_TIERS, WORLDS } from '../domain/character';
import { FilterPanel } from './FilterPanel';

describe('FilterPanel', () => {
  it('places the portrait default toggle before favorites-only in the toolbar', () => {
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
    const favoritesToggle = document.getElementById('toolbar-favorites-only');

    expect(portraitToggle).toHaveTextContent('⚧');
    expect(favoritesToggle).not.toBeNull();
    expect(
      portraitToggle.compareDocumentPosition(favoritesToggle!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
