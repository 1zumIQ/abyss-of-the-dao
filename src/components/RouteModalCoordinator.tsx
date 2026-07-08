'use client';

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { ModalInteractionState } from './ModalInteractionProvider';
import { useModalInteraction } from './ModalInteractionProvider';
import { CharacterModalLoadingState, LoreModalLoadingState } from './LoadingViews';
import type { ModalImageSize } from './modalMedia';
import { cleanModalRoutePath, type RouteModalTarget, type ScopedModalRouteTarget } from '../navigation/modalRouteTargets';
import { prefetchFullModalRoute, prefetchModalThumbnail } from '../navigation/prefetch';

type RouteModalSource = 'gallery' | 'changelog' | 'share';
type RouteModalNavigationMode = 'push' | 'replace';

type OpeningRouteModal = {
  key: string;
  targetKind: RouteModalTarget['kind'];
  href: import('next').Route;
  displayPath?: import('next').Route;
  backgroundPath: import('next').Route;
  imageThumb?: string;
  imageSize?: ModalImageSize;
  label: string;
};

type CancelledRouteModal = Pick<OpeningRouteModal, 'href' | 'displayPath'>;

type OpenRouteModalInput = {
  source: RouteModalSource;
  targetRoute: ScopedModalRouteTarget;
  backgroundPath: import('next').Route;
  context: Partial<ModalInteractionState> | ((previous: ModalInteractionState) => Partial<ModalInteractionState>);
  navigate?: RouteModalNavigationMode;
  targetKind?: RouteModalTarget['kind'];
  imageThumb?: string;
  imageSize?: ModalImageSize;
  label?: string;
};

type RouteModalCoordinatorValue = {
  openRouteModal: (input: OpenRouteModalInput) => void;
  cancelRouteModalOpen: () => void;
  completeRouteModalOpen: (...targets: Array<string | undefined>) => boolean;
  isRouteModalOpeningCancelled: (...targets: Array<string | undefined>) => boolean;
};

const noopCoordinator: RouteModalCoordinatorValue = {
  openRouteModal: () => undefined,
  cancelRouteModalOpen: () => undefined,
  completeRouteModalOpen: () => true,
  isRouteModalOpeningCancelled: () => false,
};

const RouteModalCoordinatorContext = createContext<RouteModalCoordinatorValue>(noopCoordinator);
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

function currentCleanPath(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return cleanModalRoutePath(`${window.location.pathname}${window.location.search}${window.location.hash}`);
}

function routeModalOpeningLabel(kind: RouteModalTarget['kind']): string {
  return kind === 'lore' ? '正在打开设定词条' : '正在打开人物详情';
}

export function RouteModalCoordinatorProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { patchModalInteractionState } = useModalInteraction();
  const [opening, setOpening] = useState<OpeningRouteModal | null>(null);
  const openingRef = useRef<OpeningRouteModal | null>(null);
  const cancelledRef = useRef<CancelledRouteModal | null>(null);
  const sequenceRef = useRef(0);

  const setOpeningState = useCallback((nextOpening: OpeningRouteModal | null) => {
    openingRef.current = nextOpening;
    setOpening(nextOpening);
  }, []);

  const openRouteModal = useCallback<RouteModalCoordinatorValue['openRouteModal']>((input) => {
    const key = `${input.source}:${++sequenceRef.current}:${input.targetRoute.href}`;
    const nextOpening: OpeningRouteModal = {
      key,
      targetKind: input.targetKind ?? 'character',
      href: input.targetRoute.href,
      displayPath: input.targetRoute.displayPath,
      backgroundPath: input.backgroundPath,
      imageThumb: input.imageThumb,
      imageSize: input.imageSize,
      label: input.label ?? routeModalOpeningLabel(input.targetKind ?? 'character'),
    };

    cancelledRef.current = null;
    const openingImagePatch = {
      openingImageThumb: input.imageThumb,
      openingImageSize: input.imageSize,
    };
    if (typeof input.context === 'function') {
      const contextFn = input.context;
      patchModalInteractionState((previous) => ({
        ...contextFn(previous),
        ...openingImagePatch,
      }));
    } else {
      patchModalInteractionState({
        ...input.context,
        ...openingImagePatch,
      });
    }
    prefetchModalThumbnail(input.imageThumb);
    prefetchFullModalRoute(router, input.targetRoute.href);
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
    openRouteModal,
    cancelRouteModalOpen,
    completeRouteModalOpen,
    isRouteModalOpeningCancelled,
  }), [cancelRouteModalOpen, completeRouteModalOpen, isRouteModalOpeningCancelled, openRouteModal]);

  return (
    <RouteModalCoordinatorContext.Provider value={value}>
      {children}
      {opening?.targetKind === 'lore' ? (
        <LoreModalLoadingState
          label={opening.label}
          onCancel={cancelRouteModalOpen}
        />
      ) : opening ? (
        <CharacterModalLoadingState
          label={opening.label}
          imageThumb={opening.imageThumb}
          imageSize={opening.imageSize}
          onCancel={cancelRouteModalOpen}
        />
      ) : null}
    </RouteModalCoordinatorContext.Provider>
  );
}

export function useRouteModalCoordinator() {
  return useContext(RouteModalCoordinatorContext);
}
