'use client';

import type { ReactNode } from 'react';

import { useModalInteractionContext } from '@/modules/catalog/modal/client/ModalInteractionProvider';
import { SearchHighlightLocationProvider } from '@daoyuan/wiki-ui/search/SearchHighlight';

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
