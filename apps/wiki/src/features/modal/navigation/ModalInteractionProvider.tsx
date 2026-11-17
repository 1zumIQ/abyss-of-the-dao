'use client';

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { createExternalStore, useExternalStoreSelector, type ExternalStore } from './external-store';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { ShareLandingPayload } from '@daoyuan/sharing/domain';
import type { ModalCharacterSequenceEntry } from '@/features/modal/navigation/character-sequence';
import type { ModalRouteResolver } from '@/features/modal/navigation/route-types';

export type ModalInteractionVariant = 'gallery' | 'changelog' | 'rankings';
type ModalCloseStrategy = 'history-first' | 'replace';

export type ModalInteractionState = {
  variant: ModalInteractionVariant;
  backgroundSearch?: string;
  /** The gallery mounted behind a gallery modal, which a character's facts filter in place. */
  galleryPath?: string;
  closeToPath?: import('next').Route;
  closeStrategy?: ModalCloseStrategy;
  characterSequenceEntries: readonly ModalCharacterSequenceEntry[];
  characterSequenceVersion?: VersionKey;
  shareLanding?: ShareLandingPayload;
  /** Source-owned modal route encoding; embed surfaces keep their own adapter. */
  resolveRoute?: ModalRouteResolver;
  /** Source-owned handoff used when linked navigation must leave a landing route first. */
  interceptLinkedNavigation?: (path: string) => boolean;
  suppressDisplayPathSync?: boolean;
};

type ModalInteractionActions = {
  setModalInteractionState: (
    next: ModalInteractionState | ((previous: ModalInteractionState) => ModalInteractionState)
  ) => void;
  patchModalInteractionState: (
    patch: Partial<ModalInteractionState> | ((previous: ModalInteractionState) => Partial<ModalInteractionState>)
  ) => void;
};

type ModalInteractionContextValue = ModalInteractionActions & {
  store: ExternalStore<ModalInteractionState>;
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

function createModalInteractionContextValue(
  initialState: Partial<ModalInteractionState> | undefined,
): ModalInteractionContextValue {
  const store = createExternalStore<ModalInteractionState>({
    ...defaultModalInteractionState,
    ...initialState,
    characterSequenceEntries: initialState?.characterSequenceEntries ?? defaultModalInteractionState.characterSequenceEntries,
  });

  return {
    store,
    setModalInteractionState: store.set,
    patchModalInteractionState: (patch) => {
      store.set((previous) => {
        const resolvedPatch = typeof patch === 'function' ? patch(previous) : patch;
        if (!hasModalInteractionPatchChanges(previous, resolvedPatch)) return previous;
        return {
          ...previous,
          ...resolvedPatch,
        };
      });
    },
  };
}

/**
 * Owns the source's modal interaction state in a store: the context value
 * never changes, so a patch (the Gallery's sequence on every filter change)
 * re-renders only the components that select the patched fields.
 */
export function ModalInteractionProvider({
  children,
  initialState,
}: {
  children: ReactNode;
  initialState?: Partial<ModalInteractionState>;
}) {
  const [value] = useState(() => createModalInteractionContextValue(initialState));

  return (
    <ModalInteractionContext.Provider value={value}>
      {children}
    </ModalInteractionContext.Provider>
  );
}

function useModalInteractionValue(): ModalInteractionContextValue {
  const value = useContext(ModalInteractionContext);
  if (!value) {
    throw new Error('useModalInteraction must be used within ModalInteractionProvider');
  }
  return value;
}

const selectState = (state: ModalInteractionState) => state;

/** The stable setters, without subscribing to the state. */
export function useModalInteractionActions(): ModalInteractionActions {
  const { setModalInteractionState, patchModalInteractionState } = useModalInteractionValue();
  return useMemo(
    () => ({ setModalInteractionState, patchModalInteractionState }),
    [patchModalInteractionState, setModalInteractionState],
  );
}

/**
 * One slice of the state; the component re-renders only when it changes.
 * The selector returns a field or a primitive, never a new object.
 */
export function useModalInteractionSelector<S>(selector: (state: ModalInteractionState) => S): S {
  return useExternalStoreSelector(useModalInteractionValue().store, selector);
}

/** The whole state with the setters; re-renders on every change. */
export function useModalInteraction() {
  const { store, setModalInteractionState, patchModalInteractionState } = useModalInteractionValue();
  const state = useExternalStoreSelector(store, selectState);
  return useMemo(
    () => ({ state, setModalInteractionState, patchModalInteractionState }),
    [patchModalInteractionState, setModalInteractionState, state],
  );
}

const NO_STORE = createExternalStore<ModalInteractionState | null>(null);

/**
 * Safe selector that reads null outside the provider tree. Used by components
 * that may render before the provider is mounted.
 */
export function useOptionalModalInteractionSelector<S>(selector: (state: ModalInteractionState | null) => S): S {
  const value = useContext(ModalInteractionContext);
  return useExternalStoreSelector<ModalInteractionState | null, S>(value?.store ?? NO_STORE, selector);
}

/** The stable setters, or null outside the provider tree. */
export function useOptionalModalInteractionActions(): ModalInteractionActions | null {
  const value = useContext(ModalInteractionContext);
  return useMemo(
    () => (value ? { setModalInteractionState: value.setModalInteractionState, patchModalInteractionState: value.patchModalInteractionState } : null),
    [value],
  );
}
