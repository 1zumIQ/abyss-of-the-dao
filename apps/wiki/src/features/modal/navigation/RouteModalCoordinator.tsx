'use client';
import { messages } from "./messages";
import { useLocale } from '@daoyuan/i18n/react';
import { translate, type Locale } from '@daoyuan/i18n/core';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useModalInteraction, type ModalInteractionState } from "./ModalInteractionProvider";
import { cleanModalRoutePath } from '@/features/modal/navigation/route-path';
import type { RouteModalTarget, ScopedModalRouteTarget } from '@/features/modal/navigation/route-types';
import { primeModalPageScrollLock } from '@daoyuan/modal/frame';
import { afterNextPaint } from '@daoyuan/modal/frame/after-next-paint';
import type { WikiPortraitSource } from '@/shared/character/portrait';
import type { DecodedImageHandoff } from '@/shared/character/portrait';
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
  targetName?: string;
};

export type RouteModalOpeningState = Pick<OpeningRouteModal, 'targetKind' | 'image'> & {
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
  targetName?: string;
};

type RouteModalCoordinatorValue = {
  prefetchRouteModal: (targetRoute: ScopedModalRouteTarget) => void;
  openRouteModal: (input: OpenRouteModalInput) => void;
  cancelRouteModalOpen: () => boolean;
  redirectCancelledRouteModal: (...targets: Array<string | undefined>) => boolean;
  completeRouteModalOpen: (...targets: Array<string | undefined>) => boolean;
  isRouteModalOpeningCancelled: (...targets: Array<string | undefined>) => boolean;
  trackMountedRouteModal: (...targets: Array<string | undefined>) => () => void;
  isRouteModalOpening: boolean;
  hasActiveRouteModal: boolean;
  /**
   * The page a route modal was opened over, while that modal is opening or
   * open; null with no modal, and for a modal restored from history, whose
   * background the URL no longer names. Chrome around the page reads it so it
   * keeps naming the background while the URL names the modal's target.
   */
  routeModalBackgroundPath: import('next').Route | null;
};

const noopCoordinator: RouteModalCoordinatorValue = {
  prefetchRouteModal: () => undefined,
  openRouteModal: () => undefined,
  cancelRouteModalOpen: () => false,
  redirectCancelledRouteModal: () => false,
  completeRouteModalOpen: () => true,
  isRouteModalOpeningCancelled: () => false,
  trackMountedRouteModal: () => () => undefined,
  isRouteModalOpening: false,
  hasActiveRouteModal: false,
  routeModalBackgroundPath: null,
};

const RouteModalCoordinatorContext = createContext<RouteModalCoordinatorValue>(noopCoordinator);
const RouteModalOpeningContext = createContext<RouteModalOpeningState | null>(null);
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
  const { patchModalInteractionState } = useModalInteraction();
  const { locale } = useLocale();
  const [opening, setOpening] = useState<OpeningRouteModal | null>(null);
  const [activeRouteModalKeys, setActiveRouteModalKeys] = useState<Set<string>>(() => new Set());
  const [openedOverPath, setOpenedOverPath] = useState<import('next').Route | null>(null);
  const openingRef = useRef<OpeningRouteModal | null>(null);
  const cancelledRef = useRef<CancelledRouteModal | null>(null);
  const pendingPresenceRemovalsRef = useRef(new Map<string, () => void>());
  const sequenceRef = useRef(0);

  useEffect(() => () => {
    pendingPresenceRemovalsRef.current.forEach((cancel) => cancel());
    pendingPresenceRemovalsRef.current.clear();
  }, []);

  const setOpeningState = useCallback((nextOpening: OpeningRouteModal | null) => {
    openingRef.current = nextOpening;
    setOpening(nextOpening);
  }, []);

  const prefetchRouteModal = useCallback<RouteModalCoordinatorValue['prefetchRouteModal']>((targetRoute) => {
    prefetchFullModalRoute(router, targetRoute.href);
  }, [router]);

  const openRouteModal = useCallback<RouteModalCoordinatorValue['openRouteModal']>((input) => {
    const key = `${input.source}:${++sequenceRef.current}:${input.targetRoute.href}`;
    const nextOpening: OpeningRouteModal = {
      key,
      targetKind: input.targetKind ?? 'character',
      href: input.targetRoute.href,
      displayPath: input.targetRoute.displayPath,
      backgroundPath: input.backgroundPath,
      image: input.openingImage,
      targetName: input.targetName,
    };

    cancelledRef.current = null;
    patchModalInteractionState(input.context);
    // Capture the background scroll offset before the route commit can clamp it.
    primeModalPageScrollLock();
    setOpeningState(nextOpening);
    setOpenedOverPath(input.backgroundPath);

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

  const redirectCancelledRouteModal = useCallback<RouteModalCoordinatorValue['redirectCancelledRouteModal']>((...targets) => {
    const cancelled = cancelledRef.current;
    if (!cancelled || !routeMatches(cancelled, targets)) return false;
    if (cancelled.navigationIssued) return true;

    cancelled.navigationIssued = true;
    router.replace(cancelled.backgroundPath, MODAL_ROUTE_NAVIGATION_OPTIONS);
    return true;
  }, [router]);

  const isRouteModalOpeningCancelled = useCallback<RouteModalCoordinatorValue['isRouteModalOpeningCancelled']>((...targets) => (
    routeMatches(cancelledRef.current, targets)
  ), []);

  const trackMountedRouteModal = useCallback<RouteModalCoordinatorValue['trackMountedRouteModal']>((...targets) => {
    const presenceKey = routeModalPresenceKey(targets);
    if (!presenceKey) return () => undefined;

    pendingPresenceRemovalsRef.current.get(presenceKey)?.();
    pendingPresenceRemovalsRef.current.delete(presenceKey);

    setActiveRouteModalKeys((current) => {
      if (current.has(presenceKey)) return current;
      const next = new Set(current);
      next.add(presenceKey);
      return next;
    });

    return () => {
      const cancelRemoval = afterNextPaint(() => {
        pendingPresenceRemovalsRef.current.delete(presenceKey);
        setActiveRouteModalKeys((current) => {
          if (!current.has(presenceKey)) return current;
          const next = new Set(current);
          next.delete(presenceKey);
          return next;
        });
      });
      pendingPresenceRemovalsRef.current.set(presenceKey, cancelRemoval);
    };
  }, []);

  const completeRouteModalOpen = useCallback<RouteModalCoordinatorValue['completeRouteModalOpen']>((...targets) => {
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

  const hasRouteModal = opening !== null || activeRouteModalKeys.size > 0;
  // The background belongs to the modal opened over it: forget it with the modal.
  if (!hasRouteModal && openedOverPath !== null) setOpenedOverPath(null);

  const value = useMemo<RouteModalCoordinatorValue>(() => ({
    prefetchRouteModal,
    openRouteModal,
    cancelRouteModalOpen,
    redirectCancelledRouteModal,
    completeRouteModalOpen,
    isRouteModalOpeningCancelled,
    trackMountedRouteModal,
    isRouteModalOpening: opening !== null,
    hasActiveRouteModal: activeRouteModalKeys.size > 0,
    routeModalBackgroundPath: hasRouteModal ? openedOverPath : null,
  }), [
    activeRouteModalKeys.size,
    hasRouteModal,
    openedOverPath,
    cancelRouteModalOpen,
    completeRouteModalOpen,
    isRouteModalOpeningCancelled,
    openRouteModal,
    opening,
    prefetchRouteModal,
    redirectCancelledRouteModal,
    trackMountedRouteModal,
  ]);
  const openingState = useMemo<RouteModalOpeningState | null>(() => (
    opening
      ? {
        targetKind: opening.targetKind,
        label: routeModalOpeningLabel(opening.targetKind, locale, opening.targetName),
        image: opening.image,
        onCancel: cancelRouteModalOpen,
      }
      : null
  ), [cancelRouteModalOpen, opening, locale]);

  return (
    <RouteModalCoordinatorContext.Provider value={value}>
      <RouteModalOpeningContext.Provider value={openingState}>
        {children}
      </RouteModalOpeningContext.Provider>
    </RouteModalCoordinatorContext.Provider>
  );
}

export function useRouteModalCoordinator() {
  return useContext(RouteModalCoordinatorContext);
}

export function useRouteModalOpeningState() {
  return useContext(RouteModalOpeningContext);
}
