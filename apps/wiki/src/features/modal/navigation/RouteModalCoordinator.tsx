'use client';
import { messages } from "./messages";
import { useLocale } from '@daoyuan/i18n/react';
import { translate, type Locale } from '@daoyuan/i18n/core';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useModalInteractionActions, type ModalInteractionState } from "./ModalInteractionProvider";
import { createExternalStore, useExternalStoreSelector, type ExternalStore } from "./external-store";
import { cleanModalRoutePath } from '@/features/modal/navigation/route-path';
import type { RouteModalTarget, ScopedModalRouteTarget } from '@/features/modal/navigation/route-types';
import { primeModalPageScrollLock } from '@daoyuan/modal/frame';
import { afterNextPaint } from '@daoyuan/modal/frame/after-next-paint';
import type { WikiPortraitSource } from '@/shared/character/portrait';
import type { DecodedImageHandoff } from '@/shared/character/portrait';
import type { InfoGridCharacter } from '@/shared/character/InfoGrid';
import { prefetchFullModalRoute } from "./prefetch";

type RouteModalSource = 'gallery' | 'changelog' | 'rankings' | 'share';
type RouteModalNavigationMode = 'push' | 'replace';

export type ModalOpeningImage = Readonly<{
  portrait: WikiPortraitSource;
  handoff?: DecodedImageHandoff;
}>;

type OpeningRouteModal = {
  key: string;
  targetKind: RouteModalTarget['kind'];
  href: import('next').Route;
  displayPath?: import('next').Route;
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

type OpenRouteModalInput = {
  source: RouteModalSource;
  targetRoute: ScopedModalRouteTarget;
  backgroundPath: import('next').Route;
  context: Partial<ModalInteractionState> | ((previous: ModalInteractionState) => Partial<ModalInteractionState>);
  navigate?: RouteModalNavigationMode;
  targetKind?: RouteModalTarget['kind'];
  openingImage?: ModalOpeningImage;
  facts?: InfoGridCharacter;
  targetName?: string;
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

type RouteModalCoordinatorValue = RouteModalCoordinatorActions & RouteModalStatus;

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
const MODAL_ROUTE_NAVIGATION_OPTIONS = { scroll: false } as const;

function cleanRouteTarget(target: string | undefined): string | undefined {
  if (!target) return undefined;
  return cleanModalRoutePath(target);
}

function routeMatches(candidate: RouteModalIdentity | null, targets: Array<string | undefined>): boolean {
  if (!candidate) return false;
  const candidateTargets = new Set([
    cleanRouteTarget(candidate.href),
    cleanRouteTarget(candidate.displayPath),
  ].filter(Boolean));

  return targets
    .map(cleanRouteTarget)
    .filter(Boolean)
    .some((target) => candidateTargets.has(target));
}

function routeModalPresenceKey(targets: Array<string | undefined>): string | null {
  const cleanTargets = targets
    .map(cleanRouteTarget)
    .filter((target): target is string => Boolean(target));

  if (cleanTargets.length === 0) return null;

  return Array.from(new Set(cleanTargets)).sort().join('\0');
}

function currentCleanPath(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return cleanModalRoutePath(`${window.location.pathname}${window.location.search}${window.location.hash}`);
}

function routeModalOpeningLabel(kind: RouteModalTarget['kind'], locale: Locale, name?: string): string {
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
  const sequenceRef = useRef(0);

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
    const key = `${input.source}:${++sequenceRef.current}:${input.targetRoute.href}`;
    const nextOpening: OpeningRouteModal = {
      key,
      targetKind: input.targetKind ?? 'character',
      href: input.targetRoute.href,
      displayPath: input.targetRoute.displayPath,
      backgroundPath: input.backgroundPath,
      image: input.openingImage,
      facts: input.facts,
      targetName: input.targetName,
    };

    cancelledRef.current = null;
    patchModalInteractionState(input.context);
    // Capture the background scroll offset before the route commit can clamp it.
    primeModalPageScrollLock();
    setOpeningState(nextOpening, input.backgroundPath);

    if (input.navigate === 'replace') {
      router.replace(input.targetRoute.href, MODAL_ROUTE_NAVIGATION_OPTIONS);
      return;
    }

    router.push(input.targetRoute.href, MODAL_ROUTE_NAVIGATION_OPTIONS);
  }, [patchModalInteractionState, router, setOpeningState]);

  const cancelRouteModalOpen = useCallback(() => {
    const currentOpening = openingRef.current;
    if (!currentOpening) return false;

    const currentPath = currentCleanPath();
    const backgroundPath = cleanRouteTarget(currentOpening.backgroundPath);
    const navigationIssued = !currentPath || !backgroundPath || currentPath !== backgroundPath;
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

const selectSnapshot = (snapshot: CoordinatorSnapshot) => snapshot;

/** The operations with the whole status; re-renders on every change. */
export function useRouteModalCoordinator(): RouteModalCoordinatorValue {
  const { actions, store } = useContext(RouteModalCoordinatorContext);
  const snapshot = useExternalStoreSelector(store, selectSnapshot);
  return useMemo(() => ({ ...actions, ...statusOf(snapshot) }), [actions, snapshot]);
}

const selectOpening = (snapshot: CoordinatorSnapshot) => snapshot.opening;

/** The opening route modal's loading view, or null; re-renders only with the opening. */
export function useRouteModalOpeningState(): RouteModalOpeningState | null {
  const { actions, store } = useContext(RouteModalCoordinatorContext);
  const opening = useExternalStoreSelector(store, selectOpening);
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
