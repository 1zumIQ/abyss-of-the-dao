'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import type { ShareLandingPayload } from '@/modules/catalog/sharing/ui';
import type {
  ModalCharacterSequenceEntry,
  ModalRouteResolver,
} from '@/modules/catalog/modal/contracts';
import type { WikiPortraitSource } from '@/modules/catalog/character/contracts';
import type { DecodedImageHandoff } from '@/modules/catalog/character/contracts';

export type ModalInteractionVariant = 'gallery' | 'changelog';
export type ModalCloseStrategy = 'history-first' | 'replace';

export type ModalInteractionState = {
  variant: ModalInteractionVariant;
  backgroundSearch?: string;
  closeToPath?: import('next').Route;
  closeStrategy?: ModalCloseStrategy;
  characterSequenceEntries: readonly ModalCharacterSequenceEntry[];
  characterSequenceVersion?: VersionKey;
  shareLanding?: ShareLandingPayload;
  /** Source-owned adapter for Gallery/Changelog modal route encoding. */
  resolveRoute?: ModalRouteResolver;
  /** Source-owned handoff used when linked navigation must leave a landing route first. */
  interceptLinkedNavigation?: (path: string) => boolean;
  suppressDisplayPathSync?: boolean;
  /** Canonical portrait for the currently-opening modal, used by loading.tsx shells. */
  openingPortrait?: WikiPortraitSource;
  /** Explicit decoded gallery/changelog resource shown until the matching original loads. */
  imageHandoff?: DecodedImageHandoff;
};

type ModalInteractionContextValue = {
  state: ModalInteractionState;
  setModalInteractionState: (
    next: ModalInteractionState | ((previous: ModalInteractionState) => ModalInteractionState)
  ) => void;
  patchModalInteractionState: (
    patch: Partial<ModalInteractionState> | ((previous: ModalInteractionState) => Partial<ModalInteractionState>)
  ) => void;
};

const defaultModalInteractionState: ModalInteractionState = {
  variant: 'gallery',
  characterSequenceEntries: [],
};

const ModalInteractionContext = createContext<ModalInteractionContextValue | null>(null);

function hasModalInteractionPatchChanges(
  previous: ModalInteractionState,
  patch: Partial<ModalInteractionState>,
): boolean {
  return Object.entries(patch).some(([key, value]) => (
    !Object.is(previous[key as keyof ModalInteractionState], value)
  ));
}

export function ModalInteractionProvider({
  children,
  initialState,
}: {
  children: ReactNode;
  initialState?: Partial<ModalInteractionState>;
}) {
  const [state, setState] = useState<ModalInteractionState>({
    ...defaultModalInteractionState,
    ...initialState,
    characterSequenceEntries: initialState?.characterSequenceEntries ?? defaultModalInteractionState.characterSequenceEntries,
  });

  const patchModalInteractionState = useCallback<ModalInteractionContextValue['patchModalInteractionState']>((patch) => {
    setState((previous) => {
      const resolvedPatch = typeof patch === 'function' ? patch(previous) : patch;
      if (!hasModalInteractionPatchChanges(previous, resolvedPatch)) return previous;
      return {
        ...previous,
        ...resolvedPatch,
      };
    });
  }, []);

  const value = useMemo<ModalInteractionContextValue>(() => ({
    state,
    setModalInteractionState: setState,
    patchModalInteractionState,
  }), [patchModalInteractionState, state]);

  return (
    <ModalInteractionContext.Provider value={value}>
      {children}
    </ModalInteractionContext.Provider>
  );
}

export function useModalInteraction() {
  const value = useContext(ModalInteractionContext);
  if (!value) {
    throw new Error('useModalInteraction must be used within ModalInteractionProvider');
  }
  return value;
}

/**
 * Safe accessor that returns the current ModalInteractionState or null when
 * outside the provider tree. Used by loading-state components that may render
 * before the provider is mounted.
 */
export function useModalInteractionContext(): ModalInteractionState | null {
  const value = useContext(ModalInteractionContext);
  return value?.state ?? null;
}
