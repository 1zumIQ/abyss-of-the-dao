'use client';

import { cn } from '@daoyuan/ui/cn';
import {
  RouteModalCoordinatorStateProvider,
  useRouteModalCoordinator,
  useRouteModalOpeningState,
} from '@/modules/catalog/modal/client/RouteModalCoordinator';
import {
  CharacterModalLoadingState,
  LoreModalLoadingState,
} from '@/modules/catalog/modal/loading';
import type { ReactNode } from 'react';

function RouteModalOpeningStateView() {
  const state = useRouteModalOpeningState();
  const { hasActiveRouteModal } = useRouteModalCoordinator();
  if (!state || hasActiveRouteModal) return null;

  return (
    <div className={cn(
      'c-route-modal-opening',
      state.image && 'c-route-modal-opening--with-image',
    )}>
      {state.targetKind === 'lore' ? (
        <LoreModalLoadingState label={state.label} onCancel={state.onCancel} />
      ) : (
        <CharacterModalLoadingState
          label={state.label}
          image={state.image}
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
