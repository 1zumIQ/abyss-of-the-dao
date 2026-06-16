'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { VersionKey } from '../config/versions';
import type { ShareLandingPayload } from '../domain/share';

export type ModalInteractionVariant = 'gallery' | 'changelog';

export type ModalRouteNavigationEntry = {
  version: VersionKey;
  name: string;
  imageThumb?: string;
};

export type ModalInteractionState = {
  variant: ModalInteractionVariant;
  backgroundSearch?: string;
  closeToPath?: import('next').Route;
  navigationEntries: readonly ModalRouteNavigationEntry[];
  navigationVersion?: VersionKey;
  shareLanding?: ShareLandingPayload;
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
  navigationEntries: [],
};

const ModalInteractionContext = createContext<ModalInteractionContextValue | null>(null);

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
    navigationEntries: initialState?.navigationEntries ?? defaultModalInteractionState.navigationEntries,
  });

  const patchModalInteractionState = useCallback<ModalInteractionContextValue['patchModalInteractionState']>((patch) => {
    setState((previous) => ({
      ...previous,
      ...(typeof patch === 'function' ? patch(previous) : patch),
    }));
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
