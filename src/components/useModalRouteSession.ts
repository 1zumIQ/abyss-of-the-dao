'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { VersionKey } from '../config/versions';
import { versionPath } from '../domain/characterRoute';
import {
  buildActiveModalRoutePathSet,
  buildNextModalNavigationSession,
  buildPreviousModalNavigationSession,
  clearModalCloseToPath,
  clearModalNavigationPendingPath,
  clearModalNavigationState,
  getCurrentModalRoutePath,
  isModalNavigationPendingStale,
  modalRoutePathSetHas,
  MODAL_ROUTE_NAVIGATION_OPTIONS,
  normalizeModalNavigationDepth,
  readModalCloseToPath,
  readModalNavigationPendingPath,
  readModalNavigationState,
  reconcileStaleModalNavigationPendingState,
  writeModalCloseToPath,
  writeModalNavigationState,
  type ModalNavigationSession,
} from '../navigation/modalHistory';
import {
  resolveScopedModalRoute,
  scheduleModalDisplayPath,
  type ModalRouteScope,
  type ScopedModalRouteTarget,
} from '../navigation/modalRouteTargets';
import { prefetchFullModalRoute } from '../navigation/prefetch';
import { isShareEntryPath, writeShareModalPendingTarget } from '../navigation/shareModalNavigation';
import { useModalInteraction } from './ModalInteractionProvider';
import { useRouteModalCoordinator } from './RouteModalCoordinator';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export type ModalRouteNavigationAdapter = {
  resolveHref: (canonicalPath: string) => import('next').Route;
  onClose?: () => void;
};

export type UseModalRouteSessionInput = {
  version: VersionKey;
  canonicalPath: import('next').Route;
  routeAdapter?: ModalRouteNavigationAdapter;
  onBeforeClose?: () => void;
  onBeforeReplace?: () => void;
};

export type UseModalRouteSessionResult = {
  modalRouteScope: ModalRouteScope;
  modalRouteTarget: ScopedModalRouteTarget;
  modalNavigationDepth: number;
  isOpeningCancelled: boolean;
  clearShareLanding: () => void;
  prefetchLinkedModalRoute: (path: string) => void;
  pushLinkedModalRoute: (path: string) => void;
  replaceModalRoute: (
    path: string,
    options?: { transition?: (navigate: () => void) => void },
  ) => void;
  closeModal: () => void;
  goBackToPreviousModalTarget: () => void;
};

function useLatestCallback(callback: (() => void) | undefined) {
  const callbackRef = useRef(callback);
  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  return useCallback(() => {
    callbackRef.current?.();
  }, []);
}

export function useModalRouteSession({
  version,
  canonicalPath,
  routeAdapter,
  onBeforeClose,
  onBeforeReplace,
}: UseModalRouteSessionInput): UseModalRouteSessionResult {
  const router = useRouter();
  const routerRef = useRef(router);
  const { state: modalInteraction, patchModalInteractionState } = useModalInteraction();
  const { completeRouteModalOpen, isRouteModalOpeningCancelled, trackMountedRouteModal } = useRouteModalCoordinator();
  const modalNavigationDepthRef = useRef(0);
  const [modalNavigationDepth, setModalNavigationDepth] = useState(0);
  const closeToPath = modalInteraction.closeToPath;
  const closeStrategy = modalInteraction.closeStrategy;
  const modalSequenceVersion = modalInteraction.navigationVersion ?? version;
  const modalRouteScope = useMemo<ModalRouteScope>(() => (
    modalInteraction.variant === 'changelog'
      ? 'changelog'
      : {
        kind: 'gallery',
        backgroundVersion: modalSequenceVersion,
        backgroundSearch: modalInteraction.backgroundSearch,
      }
  ), [modalInteraction.backgroundSearch, modalInteraction.variant, modalSequenceVersion]);
  const backgroundPath = versionPath(modalSequenceVersion);
  const backgroundPathRef = useRef(backgroundPath);
  const modalRouteTarget = useMemo(() => (
    resolveScopedModalRoute(canonicalPath, modalRouteScope)
  ), [canonicalPath, modalRouteScope]);
  const isOpeningCancelled = isRouteModalOpeningCancelled(
    modalRouteTarget.href,
    modalRouteTarget.displayPath,
  );
  const callBeforeClose = useLatestCallback(onBeforeClose);
  const callBeforeReplace = useLatestCallback(onBeforeReplace);
  const resolveNavigationTarget = useCallback((path: string): ScopedModalRouteTarget => {
    if (routeAdapter) {
      const href = routeAdapter.resolveHref(path);
      return { href, displayPath: href };
    }
    return resolveScopedModalRoute(path, modalRouteScope);
  }, [modalRouteScope, routeAdapter]);

  useEffect(() => {
    routerRef.current = router;
    backgroundPathRef.current = backgroundPath;
  }, [backgroundPath, router]);

  useBrowserLayoutEffect(() => {
    if (isOpeningCancelled) {
      router.replace(backgroundPath);
      return;
    }

    const releaseMountedRouteModal = trackMountedRouteModal(
      modalRouteTarget.href,
      modalRouteTarget.displayPath,
    );
    completeRouteModalOpen(modalRouteTarget.href, modalRouteTarget.displayPath);
    patchModalInteractionState({
      openingImageThumb: undefined,
      openingImageSize: undefined,
    });

    return releaseMountedRouteModal;
  }, [
    backgroundPath,
    completeRouteModalOpen,
    isOpeningCancelled,
    modalRouteTarget.displayPath,
    modalRouteTarget.href,
    patchModalInteractionState,
    router,
    trackMountedRouteModal,
  ]);

  useEffect(() => {
    if (isOpeningCancelled) return;
    if (typeof window !== 'undefined' && isShareEntryPath(window.location.pathname)) return;
    if (routeAdapter) return;
    scheduleModalDisplayPath(canonicalPath);
  }, [canonicalPath, isOpeningCancelled, routeAdapter]);

  useEffect(() => {
    if (isOpeningCancelled) return;
    writeModalCloseToPath(closeToPath);
  }, [closeToPath, isOpeningCancelled]);

  const updateModalNavigationState = useCallback((nextDepth: number, nextSession?: ModalNavigationSession, pendingPath?: string) => {
    const normalizedDepth = normalizeModalNavigationDepth(nextDepth);
    modalNavigationDepthRef.current = normalizedDepth;
    writeModalNavigationState(normalizedDepth, nextSession, pendingPath);
    setModalNavigationDepth(normalizedDepth);
  }, []);

  const reconcilePendingNavigation = useCallback(() => {
    if (!readModalNavigationPendingPath()) return false;
    if (!isModalNavigationPendingStale()) return true;

    const depth = reconcileStaleModalNavigationPendingState();
    modalNavigationDepthRef.current = depth;
    setModalNavigationDepth(depth);
    return false;
  }, []);

  const clearShareLanding = useCallback(() => {
    if (!modalInteraction.shareLanding) return;
    patchModalInteractionState({ shareLanding: undefined });
  }, [modalInteraction.shareLanding, patchModalInteractionState]);

  const detourShareEntryModalNavigation = useCallback((path: string) => {
    if (typeof window === 'undefined') return false;
    if (!isShareEntryPath(window.location.pathname)) return false;

    const storedCloseToPath = closeToPath ?? readModalCloseToPath();
    if (!storedCloseToPath) return false;

    updateModalNavigationState(0);
    writeShareModalPendingTarget(path);
    routerRef.current.replace(storedCloseToPath);
    return true;
  }, [closeToPath, updateModalNavigationState]);

  const replaceCurrentModalNavigationEntry = useCallback((nextPath: string) => {
    const currentPath = getCurrentModalRoutePath();
    const { depth, session } = readModalNavigationState();
    const normalizedDepth = normalizeModalNavigationDepth(depth);
    const canPreserveLinkedHistory = normalizedDepth > 0
      && session?.currentPath === currentPath
      && session.pathStack.length === normalizedDepth + 1
      && session.pathStack.at(-1) === currentPath;

    if (!canPreserveLinkedHistory) {
      updateModalNavigationState(0);
      return;
    }

    updateModalNavigationState(normalizedDepth, {
      currentPath: nextPath,
      pathStack: [...session.pathStack.slice(0, -1), nextPath],
    });
  }, [updateModalNavigationState]);

  const pushLinkedModalRoute = useCallback((path: string) => {
    if (detourShareEntryModalNavigation(path)) return;
    if (reconcilePendingNavigation()) return;

    const targetRoute = resolveNavigationTarget(path);
    const routeHistoryPath = targetRoute.displayPath ?? targetRoute.href;
    writeModalNavigationState(
      modalNavigationDepthRef.current + 1,
      buildNextModalNavigationSession(routeHistoryPath),
      routeHistoryPath,
    );
    routerRef.current.push(targetRoute.href, MODAL_ROUTE_NAVIGATION_OPTIONS);
  }, [detourShareEntryModalNavigation, reconcilePendingNavigation, resolveNavigationTarget]);

  const prefetchLinkedModalRoute = useCallback((path: string) => {
    const targetRoute = resolveNavigationTarget(path);
    prefetchFullModalRoute(routerRef.current, targetRoute.href);
  }, [resolveNavigationTarget]);

  const replaceModalRoute = useCallback<UseModalRouteSessionResult['replaceModalRoute']>((path, options) => {
    if (detourShareEntryModalNavigation(path)) return;

    const targetRoute = resolveNavigationTarget(path);
    const routeHistoryPath = targetRoute.displayPath ?? targetRoute.href;
    callBeforeReplace();
    replaceCurrentModalNavigationEntry(routeHistoryPath);

    const navigate = () => {
      routerRef.current.replace(targetRoute.href, MODAL_ROUTE_NAVIGATION_OPTIONS);
    };
    if (options?.transition) {
      options.transition(navigate);
      return;
    }
    navigate();
  }, [callBeforeReplace, detourShareEntryModalNavigation, replaceCurrentModalNavigationEntry, resolveNavigationTarget]);

  const closeModal = useCallback(() => {
    clearShareLanding();
    callBeforeClose();

    if (reconcilePendingNavigation()) return;

    if (routeAdapter?.onClose) {
      updateModalNavigationState(0);
      clearModalCloseToPath();
      routeAdapter.onClose();
      return;
    }

    const storedCloseToPath = closeToPath ?? readModalCloseToPath();
    if (storedCloseToPath && closeStrategy !== 'history-first') {
      updateModalNavigationState(0);
      clearModalCloseToPath();
      routerRef.current.replace(storedCloseToPath);
      return;
    }

    const depth = modalNavigationDepthRef.current;
    if (depth > 0 && typeof window.history.go === 'function') {
      updateModalNavigationState(0);
      if (storedCloseToPath) clearModalCloseToPath();
      window.history.go(-(depth + 1));
      return;
    }
    if (depth > 0) {
      updateModalNavigationState(0);
    }

    if (window.history.length > 1) {
      if (storedCloseToPath) clearModalCloseToPath();
      routerRef.current.back();
      return;
    }
    if (storedCloseToPath) {
      clearModalCloseToPath();
      routerRef.current.replace(storedCloseToPath);
      return;
    }
    routerRef.current.replace(backgroundPathRef.current);
  }, [callBeforeClose, clearShareLanding, closeStrategy, closeToPath, reconcilePendingNavigation, routeAdapter, updateModalNavigationState]);

  const goBackToPreviousModalTarget = useCallback(() => {
    if (reconcilePendingNavigation()) return;

    const depth = modalNavigationDepthRef.current;
    if (depth <= 0) return;

    const nextDepth = normalizeModalNavigationDepth(depth - 1);
    const nextSession = buildPreviousModalNavigationSession();
    writeModalNavigationState(
      nextDepth,
      nextSession,
      nextSession.currentPath,
    );
    routerRef.current.back();
  }, [reconcilePendingNavigation]);

  useEffect(() => {
    const currentPath = getCurrentModalRoutePath();
    const activeRoutePaths = buildActiveModalRoutePathSet(
      currentPath,
      modalRouteTarget.href,
      modalRouteTarget.displayPath,
    );
    const { depth, session } = readModalNavigationState();
    const pendingPath = readModalNavigationPendingPath();
    const canAcceptPendingNavigation = modalRoutePathSetHas(activeRoutePaths, session?.currentPath)
      && modalRoutePathSetHas(activeRoutePaths, pendingPath)
      && !isModalNavigationPendingStale();

    if (canAcceptPendingNavigation) {
      let cancelled = false;
      modalNavigationDepthRef.current = depth;
      queueMicrotask(() => {
        if (!cancelled) {
          setModalNavigationDepth(depth);
        }
      });
      if (depth > 0) {
        clearModalNavigationPendingPath();
      } else {
        clearModalNavigationState();
      }
      return () => {
        cancelled = true;
      };
    }

    if (pendingPath && isModalNavigationPendingStale()) {
      let cancelled = false;
      const reconciledDepth = reconcileStaleModalNavigationPendingState();
      modalNavigationDepthRef.current = reconciledDepth;
      queueMicrotask(() => {
        if (!cancelled) {
          setModalNavigationDepth(reconciledDepth);
        }
      });
      return () => {
        cancelled = true;
      };
    }

    const canReuseCommittedNavigation = depth > 0
      && session !== null
      && modalRoutePathSetHas(activeRoutePaths, session?.currentPath)
      && session.pathStack.length === depth + 1
      && modalRoutePathSetHas(activeRoutePaths, session.pathStack.at(-1));

    if (!pendingPath && canReuseCommittedNavigation) {
      let cancelled = false;
      modalNavigationDepthRef.current = depth;
      queueMicrotask(() => {
        if (!cancelled) {
          setModalNavigationDepth(depth);
        }
      });
      return () => {
        cancelled = true;
      };
    }

    modalNavigationDepthRef.current = 0;
    writeModalNavigationState(0);
    return undefined;
  }, [modalRouteTarget.displayPath, modalRouteTarget.href]);

  return {
    modalRouteScope,
    modalRouteTarget,
    modalNavigationDepth,
    isOpeningCancelled,
    clearShareLanding,
    prefetchLinkedModalRoute,
    pushLinkedModalRoute,
    replaceModalRoute,
    closeModal,
    goBackToPreviousModalTarget,
  };
}
