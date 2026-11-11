'use client';

import {
  useCallback,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import { useModalInteraction, type ModalInteractionState } from '@/features/modal/navigation/ModalInteractionProvider';
import { resolveModalRoute } from '@/features/modal/navigation/route-path';
import { type ModalCharacterSequenceEntry } from '@/features/modal/navigation/character-sequence';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { ShareLandingPayload } from '@daoyuan/sharing/domain';
import {
  isShareEntryPath,
  writeShareModalPendingTarget,
} from "./share-modal-handoff";

export type ShareLandingInteractionState = {
  closeToPath: import('next').Route;
  characterSequenceVersion: VersionKey;
  characterSequenceEntries: readonly ModalCharacterSequenceEntry[];
  shareLanding: ShareLandingPayload;
};

export function ShareLandingInteractionInitializer({
  children,
  state,
}: {
  children?: ReactNode;
  state: ShareLandingInteractionState;
}) {
  const router = useRouter();
  const replaceRouteRef = useRef(router.replace);
  const { state: modalInteraction, patchModalInteractionState } = useModalInteraction();
  useLayoutEffect(() => {
    replaceRouteRef.current = router.replace;
  }, [router.replace]);
  const interceptLinkedNavigation = useCallback((path: string) => {
    if (typeof window === 'undefined' || !isShareEntryPath(window.location.pathname)) {
      return false;
    }

    writeShareModalPendingTarget(path);
    replaceRouteRef.current(state.closeToPath);
    return true;
  }, [state.closeToPath]);

  useLayoutEffect(() => {
    patchModalInteractionState((): Partial<ModalInteractionState> => ({
      variant: 'gallery',
      closeToPath: state.closeToPath,
      closeStrategy: undefined,
      characterSequenceVersion: state.characterSequenceVersion,
      characterSequenceEntries: state.characterSequenceEntries,
      shareLanding: state.shareLanding,
      resolveRoute: resolveModalRoute,
      interceptLinkedNavigation,
      suppressDisplayPathSync: true,
    }));

    return () => {
      patchModalInteractionState((previous): Partial<ModalInteractionState> => {
        if (previous.interceptLinkedNavigation !== interceptLinkedNavigation) return {};
        return {
          resolveRoute: previous.resolveRoute === resolveModalRoute
            ? undefined
            : previous.resolveRoute,
          interceptLinkedNavigation: undefined,
          suppressDisplayPathSync: undefined,
        };
      });
    };
  }, [
    interceptLinkedNavigation,
    patchModalInteractionState,
    state.characterSequenceEntries,
    state.characterSequenceVersion,
    state.closeToPath,
    state.shareLanding,
  ]);

  return modalInteraction.suppressDisplayPathSync === true
    && modalInteraction.shareLanding === state.shareLanding
    ? children ?? null
    : null;
}
