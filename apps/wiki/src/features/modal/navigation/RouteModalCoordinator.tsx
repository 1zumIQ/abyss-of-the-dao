'use client';
import { messages } from "./messages";
import { useLocale } from '@daoyuan/i18n/react';
import { translate, type Locale } from '@daoyuan/i18n/core';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useModalInteractionActions, type ModalInteractionState } from "./ModalInteractionProvider";
import { createExternalStore, useExternalStoreSelector, type ExternalStore } from "./external-store";
import {
  buildActiveModalRoutePathSet,
  currentModalAddress,
  isSameModalRoute,
  MODAL_ROUTE_NAVIGATION_OPTIONS,
  modalRoutePathSetHas,
} from '@/features/modal/navigation/route-path';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import type { ScopedModalRouteTarget } from '@/features/modal/navigation/route-types';
import { primeModalPageScrollLock } from '@daoyuan/modal/frame/page-scroll-lock';
import { afterNextPaint } from '@daoyuan/modal/frame/after-next-paint';
import type { DecodedImageHandoff, ImageSource } from '@daoyuan/ui/image';
import { decodedImageHandoffFrom } from '@/shared/character/portrait';
import type { InfoGridCharacter } from '@/shared/character/InfoGrid';
import { prefetchFullModalRoute } from "./prefetch";
import { clearModalCloseToPath } from './modal-history';

export type ModalOpeningImage = Readonly<{
  portrait: ImageSource;
  handoff?: DecodedImageHandoff;
}>;

type OpeningRouteModal = ScopedModalRouteTarget & {
  targetKind: WikiEntryKind;
  backgroundPath: import('next').Route;
  image?: ModalOpeningImage;
  facts?: InfoGridCharacter;
  targetName?: string;
};

export type RouteModalOpeningState = Pick<OpeningRouteModal, 'targetKind' | 'image' | 'facts' | 'targetName'> & {
  label: string;
  onCancel: () => void;
};

type CancelledRouteModal = Pick<
  OpeningRouteModal,
  'href' | 'displayPath' | 'backgroundPath'
> & {
  navigationIssued: boolean;
};
type RouteModalIdentity = Pick<OpeningRouteModal, 'href' | 'displayPath'>;

type OpenRouteModalInput = Pick<OpeningRouteModal, 'backgroundPath' | 'facts' | 'targetName'> & {
  targetRoute: ScopedModalRouteTarget;
  context: Partial<ModalInteractionState> | ((previous: ModalInteractionState) => Partial<ModalInteractionState>);
  targetKind?: WikiEntryKind;
  portrait: ImageSource | undefined;
  /** Read synchronously on click. Only the image URLs survive navigation. */
  trigger?: HTMLAnchorElement;
};

type RouteModalCoordinatorActions = {
  prefetchRouteModal: (targetRoute: ScopedModalRouteTarget) => void;
  openRouteModal: (input: OpenRouteModalInput) => void;
  cancelRouteModalOpen: () => boolean;
  redirectCancelledRouteModal: (...targets: Array<string | undefined>) => boolean;
  completeRouteModalOpen: (...targets: Array<string | undefined>) => boolean;
  isRouteModalOpeningCancelled: (...targets: Array<string | undefined>) => boolean;
  trackMountedRouteModal: (...targets: Array<string | undefined>) => () => void;
};

export type RouteModalStatus = Readonly<{
  isRouteModalOpening: boolean;
  hasActiveRouteModal: boolean;
  /**
   * The page a route modal was opened over, while that modal is opening or
   * open; null with no modal, and for a modal restored from history, whose
   * background the URL no longer names. Chrome around the page reads it so it
   * keeps naming the background while the URL names the modal's target.
   */
  routeModalBackgroundPath: import('next').Route | null;
}>;

type CoordinatorSnapshot = Readonly<{
  opening: OpeningRouteModal | null;
  activeRouteModalKeys: ReadonlySet<string>;
  openedOverPath: import('next').Route | null;
}>;

const noopActions: RouteModalCoordinatorActions = {
  prefetchRouteModal: () => undefined,
  openRouteModal: () => undefined,
  cancelRouteModalOpen: () => false,
  redirectCancelledRouteModal: () => false,
  completeRouteModalOpen: () => true,
  isRouteModalOpeningCancelled: () => false,
  trackMountedRouteModal: () => () => undefined,
};

const EMPTY_SNAPSHOT: CoordinatorSnapshot = {
  opening: null,
  activeRouteModalKeys: new Set(),
  openedOverPath: null,
};
const NO_STORE = createExternalStore<CoordinatorSnapshot>(EMPTY_SNAPSHOT);

type RouteModalCoordinatorContextValue = Readonly<{
  actions: RouteModalCoordinatorActions;
  store: ExternalStore<CoordinatorSnapshot>;
}>;

const RouteModalCoordinatorContext = createContext<RouteModalCoordinatorContextValue>({
  actions: noopActions,
  store: NO_STORE,
});

function routeMatches(candidate: RouteModalIdentity | null, targets: Array<string | undefined>): boolean {
  if (!candidate) return false;
  const routes = buildActiveModalRoutePathSet(candidate.href, candidate.displayPath);
  return targets.some((target) => modalRoutePathSetHas(routes, target));
}

function routeModalPresenceKey(targets: Array<string | undefined>): string | null {
  return Array.from(buildActiveModalRoutePathSet(...targets)).sort().join('\0') || null;
}

function routeModalOpeningLabel(kind: WikiEntryKind, locale: Locale, name?: string): string {
  if (name) return translate(messages, locale, kind === 'lore' ? 'openingEntry' : 'openingCharacterDetails', { name });
  return kind === 'lore' ? translate(messages, locale, 'openingLoreEntry') : translate(messages, locale, 'openingCharacterDetailsGeneric');
}

export function RouteModalCoordinatorStateProvider({
  children,
}: {
  children: ReactNode;
}) {
  const router = useRouter();
  const { patchModalInteractionState } = useModalInteractionActions();
  const [store] = useState(() => createExternalStore<CoordinatorSnapshot>(EMPTY_SNAPSHOT));
  const openingRef = useRef<OpeningRouteModal | null>(null);
  const cancelledRef = useRef<CancelledRouteModal | null>(null);
  const pendingPresenceRemovalsRef = useRef(new Map<string, () => void>());

  useEffect(() => () => {
    pendingPresenceRemovalsRef.current.forEach((cancel) => cancel());
    pendingPresenceRemovalsRef.current.clear();
  }, []);

  // The background belongs to the modal opened over it: forget it with the modal.
  const updateSnapshot = useCallback((update: (previous: CoordinatorSnapshot) => Partial<CoordinatorSnapshot>) => {
    store.set((previous) => {
      const patch = update(previous);
      const opening = patch.opening === undefined ? previous.opening : patch.opening;
      const activeRouteModalKeys = patch.activeRouteModalKeys ?? previous.activeRouteModalKeys;
      const next: CoordinatorSnapshot = {
        opening,
        activeRouteModalKeys,
        openedOverPath: opening === null && activeRouteModalKeys.size === 0
          ? null
          : patch.openedOverPath === undefined ? previous.openedOverPath : patch.openedOverPath,
      };
      return next.opening === previous.opening
        && next.activeRouteModalKeys === previous.activeRouteModalKeys
        && next.openedOverPath === previous.openedOverPath
        ? previous
        : next;
    });
  }, [store]);

  const setOpeningState = useCallback((nextOpening: OpeningRouteModal | null, openedOverPath?: import('next').Route) => {
    openingRef.current = nextOpening;
    updateSnapshot(() => (openedOverPath === undefined
      ? { opening: nextOpening }
      : { opening: nextOpening, openedOverPath }));
  }, [updateSnapshot]);

  const prefetchRouteModal = useCallback<RouteModalCoordinatorActions['prefetchRouteModal']>((targetRoute) => {
    prefetchFullModalRoute(router, targetRoute.href);
  }, [router]);

  const openRouteModal = useCallback<RouteModalCoordinatorActions['openRouteModal']>((input) => {
    const nextOpening: OpeningRouteModal = {
      targetKind: input.targetKind ?? 'character',
      href: input.targetRoute.href,
      displayPath: input.targetRoute.displayPath,
      backgroundPath: input.backgroundPath,
      image: input.portrait ? {
        portrait: input.portrait,
        handoff: decodedImageHandoffFrom(input.portrait.url, input.trigger),
      } : undefined,
      facts: input.facts,
      targetName: input.targetName,
    };

    cancelledRef.current = null;
    // Browser Back can leave the previous modal's close target in session storage.
    clearModalCloseToPath();
    patchModalInteractionState(input.context);
    // Capture the background scroll offset before the route commit can clamp it.
    primeModalPageScrollLock();
    setOpeningState(nextOpening, input.backgroundPath);

    router.push(input.targetRoute.href, MODAL_ROUTE_NAVIGATION_OPTIONS);
  }, [patchModalInteractionState, router, setOpeningState]);

  const cancelRouteModalOpen = useCallback(() => {
    const currentOpening = openingRef.current;
    if (!currentOpening) return false;

    const navigationIssued = !isSameModalRoute(currentModalAddress(), currentOpening.backgroundPath);
    cancelledRef.current = {
      href: currentOpening.href,
      displayPath: currentOpening.displayPath,
      backgroundPath: currentOpening.backgroundPath,
      navigationIssued,
    };
    setOpeningState(null);
    if (navigationIssued) {
      router.replace(currentOpening.backgroundPath, MODAL_ROUTE_NAVIGATION_OPTIONS);
    }
    return true;
  }, [router, setOpeningState]);

  const redirectCancelledRouteModal = useCallback<RouteModalCoordinatorActions['redirectCancelledRouteModal']>((...targets) => {
    const cancelled = cancelledRef.current;
    if (!cancelled || !routeMatches(cancelled, targets)) return false;
    if (cancelled.navigationIssued) return true;

    cancelled.navigationIssued = true;
    router.replace(cancelled.backgroundPath, MODAL_ROUTE_NAVIGATION_OPTIONS);
    return true;
  }, [router]);

  const isRouteModalOpeningCancelled = useCallback<RouteModalCoordinatorActions['isRouteModalOpeningCancelled']>((...targets) => (
    routeMatches(cancelledRef.current, targets)
  ), []);

  const trackMountedRouteModal = useCallback<RouteModalCoordinatorActions['trackMountedRouteModal']>((...targets) => {
    const presenceKey = routeModalPresenceKey(targets);
    if (!presenceKey) return () => undefined;

    pendingPresenceRemovalsRef.current.get(presenceKey)?.();
    pendingPresenceRemovalsRef.current.delete(presenceKey);

    updateSnapshot(({ activeRouteModalKeys: current }) => {
      if (current.has(presenceKey)) return {};
      const next = new Set(current);
      next.add(presenceKey);
      return { activeRouteModalKeys: next };
    });

    return () => {
      const cancelRemoval = afterNextPaint(() => {
        pendingPresenceRemovalsRef.current.delete(presenceKey);
        updateSnapshot(({ activeRouteModalKeys: current }) => {
          if (!current.has(presenceKey)) return {};
          const next = new Set(current);
          next.delete(presenceKey);
          return { activeRouteModalKeys: next };
        });
      });
      pendingPresenceRemovalsRef.current.set(presenceKey, cancelRemoval);
    };
  }, [updateSnapshot]);

  const completeRouteModalOpen = useCallback<RouteModalCoordinatorActions['completeRouteModalOpen']>((...targets) => {
    if (routeMatches(cancelledRef.current, targets)) {
      return false;
    }

    const currentOpening = openingRef.current;
    if (!currentOpening || routeMatches(currentOpening, targets)) {
      setOpeningState(null);
    }
    cancelledRef.current = null;
    return true;
  }, [setOpeningState]);

  const value = useMemo<RouteModalCoordinatorContextValue>(() => ({
    store,
    actions: {
      prefetchRouteModal,
      openRouteModal,
      cancelRouteModalOpen,
      redirectCancelledRouteModal,
      completeRouteModalOpen,
      isRouteModalOpeningCancelled,
      trackMountedRouteModal,
    },
  }), [
    cancelRouteModalOpen,
    completeRouteModalOpen,
    isRouteModalOpeningCancelled,
    openRouteModal,
    prefetchRouteModal,
    redirectCancelledRouteModal,
    store,
    trackMountedRouteModal,
  ]);

  return (
    <RouteModalCoordinatorContext.Provider value={value}>
      {children}
    </RouteModalCoordinatorContext.Provider>
  );
}

function statusOf(snapshot: CoordinatorSnapshot): RouteModalStatus {
  return {
    isRouteModalOpening: snapshot.opening !== null,
    hasActiveRouteModal: snapshot.activeRouteModalKeys.size > 0,
    routeModalBackgroundPath: snapshot.openedOverPath,
  };
}

/**
 * The coordinator's operations. Their identities are stable, and reading them
 * does not subscribe to a modal opening or closing.
 */
export function useRouteModalActions(): RouteModalCoordinatorActions {
  return useContext(RouteModalCoordinatorContext).actions;
}

/**
 * One slice of the route modal status; the component re-renders only when the
 * selected value changes. The selector returns a primitive or a field.
 */
export function useRouteModalStatus<S>(selector: (status: RouteModalStatus) => S): S {
  const { store } = useContext(RouteModalCoordinatorContext);
  return useExternalStoreSelector(store, (snapshot) => selector(statusOf(snapshot)));
}

const selectOpening = (snapshot: CoordinatorSnapshot) => snapshot.opening;
const selectVisibleOpening = (snapshot: CoordinatorSnapshot) => (
  snapshot.activeRouteModalKeys.size === 0 ? snapshot.opening : null
);

/** Opening data survives the handoff to a mounted route, but its layout view does not. */
export function useRouteModalOpeningState(scope: 'current' | 'visible' = 'current'): RouteModalOpeningState | null {
  const { actions, store } = useContext(RouteModalCoordinatorContext);
  const opening = useExternalStoreSelector(store, scope === 'visible' ? selectVisibleOpening : selectOpening);
  const { locale } = useLocale();
  const { cancelRouteModalOpen } = actions;
  return useMemo<RouteModalOpeningState | null>(() => (
    opening
      ? {
        targetKind: opening.targetKind,
        label: routeModalOpeningLabel(opening.targetKind, locale, opening.targetName),
        image: opening.image,
        facts: opening.facts,
        targetName: opening.targetName,
        onCancel: cancelRouteModalOpen,
      }
      : null
  ), [cancelRouteModalOpen, opening, locale]);
}
