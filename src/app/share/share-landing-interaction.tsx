'use client';

import { useLayoutEffect } from 'react';
import {
  useModalInteraction,
  type ModalInteractionState,
} from '../../components/ModalInteractionProvider';
import type { ModalCharacterSequenceEntry } from '../../components/modalCharacterSequence';
import type { VersionKey } from '@/modules/catalog/versioning';
import type { ShareLandingPayload } from '@/modules/catalog/sharing/domain';

export type ShareLandingInteractionState = {
  closeToPath: import('next').Route;
  characterSequenceVersion: VersionKey;
  characterSequenceEntries: readonly ModalCharacterSequenceEntry[];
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
      characterSequenceVersion: state.characterSequenceVersion,
      characterSequenceEntries: state.characterSequenceEntries,
      shareLanding: state.shareLanding,
    }));
  }, [patchModalInteractionState, state]);

  return null;
}
