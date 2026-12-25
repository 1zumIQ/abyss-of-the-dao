import { useState } from 'react';
import {
  BUILTIN_GALLERY_FILTER_OPTIONS,
  everyOptionSelected,
  facetFilters,
  filterCharacters,
  GALLERY_FACETS,
  galleryFacetFilterGroups,
  type GalleryFacet,
  type GalleryFilterGroup,
} from '@/features/gallery/filter-characters';

type Selection = Partial<Record<GalleryFacet, ReadonlySet<string>>>;

/** The game's filter groups over local state, for rendering the panel outside a gallery. */
export function useBuiltinFilterGroups(): { groups: GalleryFilterGroup[]; activeFilterCount: number; reset: () => void } {
  // A facet without a selection of its own has every option selected.
  const [selection, setSelection] = useState<Selection>({});
  const facets = facetFilters(BUILTIN_GALLERY_FILTER_OPTIONS, (facet, options) => selection[facet] ?? new Set(options));
  return {
    groups: galleryFacetFilterGroups(
      BUILTIN_GALLERY_FILTER_OPTIONS,
      facets,
      // Without characters no option would show one, so every option reads as empty.
      filterCharacters([], { facets, packageIds: null, locationIds: new Set(), favoritesOnly: false, favoriteIds: new Set() }).options,
      (facet, selected) => setSelection((previous) => ({ ...previous, [facet]: selected })),
    ),
    activeFilterCount: GALLERY_FACETS.filter((facet) => !everyOptionSelected(facets[facet])).length,
    reset: () => setSelection({}),
  };
}
