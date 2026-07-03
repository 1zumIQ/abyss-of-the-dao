'use client';

import { useLayoutEffect } from 'react';
import {
  useModalInteraction,
  type ModalInteractionState,
  type ModalRouteNavigationEntry,
} from '../../components/ModalInteractionProvider';
import type { VersionKey } from '../../config/versions';
import type { ShareLandingPayload } from '../../domain/share';

export type ShareLandingInteractionState = {
  closeToPath: import('next').Route;
  navigationVersion: VersionKey;
  navigationEntries: readonly ModalRouteNavigationEntry[];
  shareLanding: ShareLandingPayload;
};

export function ShareLandingInteractionInitializer({ state }: { state: ShareLandingInteractionState }) {
  const { patchModalInteractionState } = useModalInteraction();

  useLayoutEffect(() => {
    patchModalInteractionState((previous): Partial<ModalInteractionState> => ({
      ...previous,
      variant: 'gallery',
      closeToPath: state.closeToPath,
      closeStrategy: undefined,
      navigationVersion: state.navigationVersion,
      navigationEntries: state.navigationEntries,
      shareLanding: state.shareLanding,
    }));
  }, [patchModalInteractionState, state]);

  return null;
}
