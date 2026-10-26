'use client';

import type { ReactNode } from 'react';

import { useModalInteractionContext } from '@/features/modal/navigation/ModalInteractionProvider';
import { SearchHighlightLocationProvider } from '@/shared/search/SearchHighlight';

export function ModalSearchHighlightProvider({ children }: { children: ReactNode }) {
  const modalInteraction = useModalInteractionContext();
  const fallbackSearch = modalInteraction?.variant === 'gallery'
    ? modalInteraction.backgroundSearch
    : undefined;

  return (
    <SearchHighlightLocationProvider fallbackSearch={fallbackSearch}>
      {children}
    </SearchHighlightLocationProvider>
  );
}
