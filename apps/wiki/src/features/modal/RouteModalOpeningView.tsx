'use client';

import type { ReactNode } from 'react';
import { ModalFrameSlot } from '@daoyuan/modal/frame';
import { useRouteModalOpeningState, useRouteModalStatus } from '@/features/modal/navigation/RouteModalCoordinator';
import { CharacterModalLoadingState, LoreModalLoadingState } from '@/features/modal/loading/ModalLoadingStates';

/** An optimistic opening and its route share the backdrop and sizing wrapper.
 * A history or share entry without an opening still supplies its own frame. */
export function RouteModalOpeningView({ children }: { children?: ReactNode }) {
  const opening = useRouteModalOpeningState('visible');
  const openedOverPage = useRouteModalStatus((status) => status.routeModalBackgroundPath !== null);
  if (!openedOverPage) return children;

  return (
    <ModalFrameSlot
      onDismiss={opening?.onCancel}
      wrapperClassName={opening && !opening.image ? 'c-route-modal-opening' : undefined}
    >
      {children}
      {opening && (opening.targetKind === 'lore'
        ? <LoreModalLoadingState onCancel={opening.onCancel} />
        : <CharacterModalLoadingState {...opening} />)}
    </ModalFrameSlot>
  );
}
