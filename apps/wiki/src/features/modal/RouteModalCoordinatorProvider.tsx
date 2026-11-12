'use client';

import { cn } from '@daoyuan/ui/cn';
import { RouteModalCoordinatorStateProvider, useRouteModalOpeningState, useRouteModalStatus, type RouteModalStatus } from '@/features/modal/navigation/RouteModalCoordinator';
import { CharacterModalLoadingState, LoreModalLoadingState } from '@/features/modal/loading/ModalLoadingStates';
import type { ReactNode } from 'react';

const selectHasActiveRouteModal = (status: RouteModalStatus) => status.hasActiveRouteModal;

function RouteModalOpeningStateView() {
  const state = useRouteModalOpeningState();
  const hasActiveRouteModal = useRouteModalStatus(selectHasActiveRouteModal);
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
