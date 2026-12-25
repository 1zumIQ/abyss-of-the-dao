'use client';

import { cn } from '@daoyuan/ui/cn';
import { useRouteModalOpeningState, useRouteModalStatus, type RouteModalStatus } from '@/features/modal/navigation/RouteModalCoordinator';
import { CharacterModalLoadingState, LoreModalLoadingState } from '@/features/modal/loading/ModalLoadingStates';

const selectHasActiveRouteModal = (status: RouteModalStatus) => status.hasActiveRouteModal;

/** The loading modal a page shows from the click until its route modal mounts. */
export function RouteModalOpeningView() {
  const state = useRouteModalOpeningState();
  const hasActiveRouteModal = useRouteModalStatus(selectHasActiveRouteModal);
  if (!state || hasActiveRouteModal) return null;

  return (
    <div className={cn(
      'c-route-modal-opening',
      state.image && 'c-route-modal-opening--with-image',
    )}>
      {state.targetKind === 'lore' ? (
        <LoreModalLoadingState onCancel={state.onCancel} />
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
