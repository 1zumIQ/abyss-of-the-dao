'use client';

import {
  RouteModalCoordinatorStateProvider,
  useRouteModalOpeningState,
} from '@/modules/catalog/modal/client/RouteModalCoordinator';
import {
  CharacterModalLoadingState,
  LoreModalLoadingState,
} from '@/modules/catalog/modal/loading';
import type { ReactNode } from 'react';

function RouteModalOpeningStateView() {
  const state = useRouteModalOpeningState();
  if (!state) return null;

  return (
    <div className="c-route-modal-opening">
      {state.targetKind === 'lore' ? (
        <LoreModalLoadingState label={state.label} onCancel={state.onCancel} />
      ) : (
        <CharacterModalLoadingState
          label={state.label}
          portrait={state.portrait}
          onCancel={state.onCancel}
        />
      )}
    </div>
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
