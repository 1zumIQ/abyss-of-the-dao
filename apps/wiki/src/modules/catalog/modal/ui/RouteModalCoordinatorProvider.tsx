'use client';

import {
  RouteModalCoordinatorStateProvider,
  useRouteModalOpeningState,
} from '@/modules/catalog/modal/client';
import {
  CharacterModalLoadingState,
  LoreModalLoadingState,
} from '@/modules/catalog/modal/loading';
import type { ReactNode } from 'react';

function RouteModalOpeningStateView() {
  const state = useRouteModalOpeningState();
  if (!state) return null;

  return state.targetKind === 'lore' ? (
    <LoreModalLoadingState label={state.label} onCancel={state.onCancel} />
  ) : (
    <CharacterModalLoadingState
      label={state.label}
      imageThumb={state.imageThumb}
      imageSize={state.imageSize}
      onCancel={state.onCancel}
    />
  );
}

export function RouteModalCoordinatorProvider({ children }: { children: ReactNode }) {
  return (
    <RouteModalCoordinatorStateProvider>
      {children}
      <RouteModalOpeningStateView />
    </RouteModalCoordinatorStateProvider>
  );
}
