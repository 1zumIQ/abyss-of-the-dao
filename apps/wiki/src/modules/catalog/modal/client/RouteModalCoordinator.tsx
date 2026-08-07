'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useModalInteraction, type ModalInteractionState } from './ModalInteractionProvider';
import { cleanModalRoutePath } from '@/modules/catalog/modal/routes';
import type { RouteModalTarget, ScopedModalRouteTarget } from '@/modules/catalog/modal/contracts';
import { primeModalPageScrollLock } from './modal-page-scroll-lock';
import { afterNextPaint } from './after-next-paint';
import type { WikiPortraitSource } from '@/modules/catalog/character/contracts';
import type { DecodedImageHandoff } from '@/modules/catalog/character/contracts';
import { prefetchFullModalRoute } from './prefetch';

type RouteModalSource = 'gallery' | 'changelog' | 'share';
type RouteModalNavigationMode = 'push' | 'replace';

type OpeningRouteModal = {
  key: string;
  targetKind: RouteModalTarget['kind'];
  href: import('next').Route;
  displayPath?: import('next').Route;
  backgroundPath: import('next').Route;
  portrait?: WikiPortraitSource;
  label: string;
};

export type RouteModalOpeningState = Pick<
  OpeningRouteModal,
  'targetKind' | 'label' | 'portrait'
> & {
  onCancel: () => void;
};

type CancelledRouteModal = Pick<OpeningRouteModal, 'href' | 'displayPath'>;

export type OpenRouteModalInput = {
  source: RouteModalSource;
  targetRoute: ScopedModalRouteTarget;
  backgroundPath: import('next').Route;
  context: Partial<ModalInteractionState> | ((previous: ModalInteractionState) => Partial<ModalInteractionState>);
  navigate?: RouteModalNavigationMode;
  targetKind?: RouteModalTarget['kind'];
  portrait?: WikiPortraitSource;
  imageHandoff?: DecodedImageHandoff;
  label?: string;
};

type RouteModalCoordinatorValue = {
  prefetchRouteModal: (targetRoute: ScopedModalRouteTarget) => void;
  openRouteModal: (input: OpenRouteModalInput) => void;
  cancelRouteModalOpen: () => void;
  completeRouteModalOpen: (...targets: Array<string | undefined>) => boolean;
  isRouteModalOpeningCancelled: (...targets: Array<string | undefined>) => boolean;
  trackMountedRouteModal: (...targets: Array<string | undefined>) => () => void;
  isRouteModalOpening: boolean;
  hasActiveRouteModal: boolean;
};

const noopCoordinator: RouteModalCoordinatorValue = {
  prefetchRouteModal: () => undefined,
  openRouteModal: () => undefined,
  cancelRouteModalOpen: () => undefined,
  completeRouteModalOpen: () => true,
  isRouteModalOpeningCancelled: () => false,
  trackMountedRouteModal: () => () => undefined,
  isRouteModalOpening: false,
  hasActiveRouteModal: false,
};

const RouteModalCoordinatorContext = createContext<RouteModalCoordinatorValue>(noopCoordinator);
const RouteModalOpeningContext = createContext<RouteModalOpeningState | null>(null);
const MODAL_ROUTE_NAVIGATION_OPTIONS = { scroll: false } as const;

function cleanRouteTarget(target: string | undefined): string | undefined {
  if (!target) return undefined;
  return cleanModalRoutePath(target);
}

function routeMatches(cancelled: CancelledRouteModal | null, targets: Array<string | undefined>): boolean {
  if (!cancelled) return false;
  const cancelledTargets = new Set([
    cleanRouteTarget(cancelled.href),
    cleanRouteTarget(cancelled.displayPath),
  ].filter(Boolean));

  return targets
    .map(cleanRouteTarget)
    .filter(Boolean)
    .some((target) => cancelledTargets.has(target));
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

function routeModalOpeningLabel(kind: RouteModalTarget['kind']): string {
  return kind === 'lore' ? '正在打开设定词条' : '正在打开人物详情';
}

export function RouteModalCoordinatorStateProvider({
  children,
}: {
  children: ReactNode;
}) {
  const router = useRouter();
  const { patchModalInteractionState } = useModalInteraction();
  const [opening, setOpening] = useState<OpeningRouteModal | null>(null);
  const [activeRouteModalKeys, setActiveRouteModalKeys] = useState<Set<string>>(() => new Set());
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
      portrait: input.portrait,
      label: input.label ?? routeModalOpeningLabel(input.targetKind ?? 'character'),
    };

    cancelledRef.current = null;
    const openingPortraitPatch = {
      openingPortrait: input.portrait,
      imageHandoff: input.imageHandoff,
    };
    if (typeof input.context === 'function') {
      const contextFn = input.context;
      patchModalInteractionState((previous) => ({
        ...contextFn(previous),
        ...openingPortraitPatch,
      }));
    } else {
      patchModalInteractionState({
        ...input.context,
        ...openingPortraitPatch,
      });
    }
    // Capture the background scroll offset before the route commit can clamp it.
    primeModalPageScrollLock();
    setOpeningState(nextOpening);

    if (input.navigate === 'replace') {
      router.replace(input.targetRoute.href, MODAL_ROUTE_NAVIGATION_OPTIONS);
      return;
    }

    router.push(input.targetRoute.href, MODAL_ROUTE_NAVIGATION_OPTIONS);
  }, [patchModalInteractionState, router, setOpeningState]);

  const cancelRouteModalOpen = useCallback(() => {
    const currentOpening = openingRef.current;
    if (!currentOpening) return;

    cancelledRef.current = {
      href: currentOpening.href,
      displayPath: currentOpening.displayPath,
    };
    setOpeningState(null);

    const currentPath = currentCleanPath();
    const backgroundPath = cleanRouteTarget(currentOpening.backgroundPath);
    if (backgroundPath && currentPath && currentPath !== backgroundPath) {
      router.replace(currentOpening.backgroundPath, MODAL_ROUTE_NAVIGATION_OPTIONS);
    }
  }, [router, setOpeningState]);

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

  const value = useMemo<RouteModalCoordinatorValue>(() => ({
    prefetchRouteModal,
    openRouteModal,
    cancelRouteModalOpen,
    completeRouteModalOpen,
    isRouteModalOpeningCancelled,
    trackMountedRouteModal,
    isRouteModalOpening: opening !== null,
    hasActiveRouteModal: activeRouteModalKeys.size > 0,
  }), [
    activeRouteModalKeys.size,
    cancelRouteModalOpen,
    completeRouteModalOpen,
    isRouteModalOpeningCancelled,
    openRouteModal,
    opening,
    prefetchRouteModal,
    trackMountedRouteModal,
  ]);
  const openingState = useMemo<RouteModalOpeningState | null>(() => (
    opening
      ? {
        targetKind: opening.targetKind,
        label: opening.label,
        portrait: opening.portrait,
        onCancel: cancelRouteModalOpen,
      }
      : null
  ), [cancelRouteModalOpen, opening]);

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
