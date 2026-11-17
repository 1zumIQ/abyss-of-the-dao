'use client';

import type { ReactNode } from 'react';

import { useOptionalModalInteractionSelector, type ModalInteractionState } from '@/features/modal/navigation/ModalInteractionProvider';
import { SearchHighlightLocationProvider } from '@/shared/search/SearchHighlight';

function selectGalleryBackgroundSearch(state: ModalInteractionState | null): string | undefined {
  return state?.variant === 'gallery' ? state.backgroundSearch : undefined;
}

export function ModalSearchHighlightProvider({ children }: { children: ReactNode }) {
  const fallbackSearch = useOptionalModalInteractionSelector(selectGalleryBackgroundSearch);

  return (
    <SearchHighlightLocationProvider fallbackSearch={fallbackSearch}>
      {children}
    </SearchHighlightLocationProvider>
  );
}
