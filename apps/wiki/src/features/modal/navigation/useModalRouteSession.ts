'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useEffectRunner } from '@daoyuan/effect-kit/react';
import type { VersionKey } from '@daoyuan/content/versioning';
import { versionPath } from '@daoyuan/content/versioning';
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
  readModalNavigationHistoryState,
  readModalNavigationState,
  reconcileStaleModalNavigationPendingState,
  writeModalCloseToPath,
  writeModalNavigationState,
  type ModalNavigationSession,
} from "./modal-history";
import { restoreModalRouterHistoryPath, scheduleModalDisplayPath } from '@/features/modal/navigation/route-history';
import { resolveModalRoute } from '@/features/modal/navigation/route-path';
import type { ScopedModalRouteTarget } from '@/features/modal/navigation/route-types';
import { prefetchFullModalRoute } from "./prefetch";
import type { ModalSurfaceRouteAdapter } from '@/features/modal/navigation/route-types';
import { useModalInteractionActions, useModalInteractionSelector, type ModalInteractionState } from "./ModalInteractionProvider";
import { useRouteModalActions, useRouteModalStatus, type RouteModalStatus } from "./RouteModalCoordinator";

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const selectCloseToPath = (state: ModalInteractionState) => state.closeToPath;
const selectCloseStrategy = (state: ModalInteractionState) => state.closeStrategy;
const selectCharacterSequenceVersion = (state: ModalInteractionState) => state.characterSequenceVersion;
const selectResolveRoute = (state: ModalInteractionState) => state.resolveRoute;
const selectSuppressDisplayPathSync = (state: ModalInteractionState) => state.suppressDisplayPathSync;
const selectShareLanding = (state: ModalInteractionState) => state.shareLanding;
const selectInterceptLinkedNavigation = (state: ModalInteractionState) => state.interceptLinkedNavigation;
const selectIsRouteModalOpening = (status: RouteModalStatus) => status.isRouteModalOpening;

export type UseModalRouteSessionInput = {
  /** The builtin version whose Gallery a modal closes to when it has no history to go back to. */
  version?: VersionKey;
  /** Where a modal outside a builtin version closes to without history; wins over `version`. */
  closeFallbackPath?: import('next').Route;
  canonicalPath: import('next').Route;
  routeAdapter?: ModalSurfaceRouteAdapter;
  onBeforeClose?: () => void;
  onBeforeReplace?: () => void;
  completeOpeningWhenMounted?: boolean;
  syncDisplayPath?: boolean;
};

export type UseModalRouteSessionResult = {
  modalRouteTarget: ScopedModalRouteTarget;
  resolveModalPath: (path: string) => ScopedModalRouteTarget;
  modalNavigationDepth: number;
  isOpeningCancelled: boolean;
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

function resolveCommittedModalDisplayPath(
  modalRouteTarget: ScopedModalRouteTarget,
  canonicalPath: import('next').Route,
  resolveNavigationTarget: (path: string) => ScopedModalRouteTarget,
): import('next').Route {
  const fallbackPath = modalRouteTarget.displayPath ?? canonicalPath;
  const pendingPath = readModalNavigationPendingPath();
  if (!pendingPath || isModalNavigationPendingStale()) return fallbackPath;

  const { session } = readModalNavigationState();
  if (session?.currentPath !== pendingPath) return fallbackPath;

  const pendingTarget = resolveNavigationTarget(pendingPath);
  if (pendingTarget.displayPath !== pendingPath) return fallbackPath;
  const activeRoutePaths = buildActiveModalRoutePathSet(
    modalRouteTarget.href,
    modalRouteTarget.displayPath,
  );
  if (!modalRoutePathSetHas(activeRoutePaths, pendingTarget.href)) return fallbackPath;

  return pendingTarget.displayPath ?? fallbackPath;
}

export function useModalRouteSession({
  version,
  closeFallbackPath,
  canonicalPath,
  routeAdapter,
  onBeforeClose,
  onBeforeReplace,
  completeOpeningWhenMounted = true,
  syncDisplayPath = true,
}: UseModalRouteSessionInput): UseModalRouteSessionResult {
  const router = useRouter();
  const runner = useEffectRunner();
  const routerRef = useRef(router);
  const { patchModalInteractionState } = useModalInteractionActions();
  const closeToPath = useModalInteractionSelector(selectCloseToPath);
  const closeStrategy = useModalInteractionSelector(selectCloseStrategy);
  const sourceSequenceVersion = useModalInteractionSelector(selectCharacterSequenceVersion);
  const sourceResolveRoute = useModalInteractionSelector(selectResolveRoute);
  const suppressDisplayPathSync = useModalInteractionSelector(selectSuppressDisplayPathSync);
  const shareLanding = useModalInteractionSelector(selectShareLanding);
  const interceptLinkedNavigation = useModalInteractionSelector(selectInterceptLinkedNavigation);
  const {
    cancelRouteModalOpen,
    completeRouteModalOpen,
    isRouteModalOpeningCancelled,
    redirectCancelledRouteModal,
    trackMountedRouteModal,
  } = useRouteModalActions();
  // The cancellation read below is a ref; an opening that starts or ends
  // (a cancel clears it) renders the session again to read it.
  useRouteModalStatus(selectIsRouteModalOpening);
  const modalNavigationDepthRef = useRef(0);
  const [modalNavigationDepth, setModalNavigationDepth] = useState(0);
  const characterSequenceVersion = sourceSequenceVersion ?? version;
  const resolveSourceRoute = sourceResolveRoute ?? resolveModalRoute;
  const backgroundPath = closeFallbackPath
    ?? (characterSequenceVersion ? versionPath(characterSequenceVersion) : '/' as import('next').Route);
  const backgroundPathRef = useRef(backgroundPath);
  const modalRouteTarget = useMemo(() => (
    routeAdapter?.resolveRoute(canonicalPath) ?? resolveSourceRoute(canonicalPath)
  ), [canonicalPath, resolveSourceRoute, routeAdapter]);
  const modalRouterPath = modalRouteTarget.href;
  const isOpeningCancelled = isRouteModalOpeningCancelled(
    modalRouteTarget.href,
    modalRouteTarget.displayPath,
  );
  const callBeforeClose = useLatestCallback(onBeforeClose);
  const callBeforeReplace = useLatestCallback(onBeforeReplace);
  // One-shot per session: a close stays in progress until the modal unmounts,
  // so a rapid second close (double click, click plus Escape) cannot navigate
  // twice while the first close transition still keeps the modal mounted.
  const closeRequestedRef = useRef(false);
  const resolveNavigationTarget = useCallback((path: string): ScopedModalRouteTarget => {
    if (routeAdapter) return routeAdapter.resolveRoute(path);
    return resolveSourceRoute(path);
  }, [resolveSourceRoute, routeAdapter]);

  useEffect(() => {
    routerRef.current = router;
    backgroundPathRef.current = backgroundPath;
  }, [backgroundPath, router]);

  useBrowserLayoutEffect(() => {
    if (isOpeningCancelled) {
      redirectCancelledRouteModal(modalRouteTarget.href, modalRouteTarget.displayPath);
      return;
    }

    closeRequestedRef.current = false;
    const releaseMountedRouteModal = trackMountedRouteModal(
      modalRouteTarget.href,
      modalRouteTarget.displayPath,
    );
    if (completeOpeningWhenMounted) {
      completeRouteModalOpen(modalRouteTarget.href, modalRouteTarget.displayPath);
    }

    return releaseMountedRouteModal;
  }, [
    completeOpeningWhenMounted,
    completeRouteModalOpen,
    isOpeningCancelled,
    modalRouteTarget.displayPath,
    modalRouteTarget.href,
    redirectCancelledRouteModal,
    trackMountedRouteModal,
  ]);

  useEffect(() => {
    if (isOpeningCancelled || !syncDisplayPath) return;
    if (suppressDisplayPathSync) return;
    return scheduleModalDisplayPath(
      resolveCommittedModalDisplayPath(
        modalRouteTarget,
        canonicalPath,
        resolveNavigationTarget,
      ),
      modalRouteTarget.href,
      { runner },
    );
  }, [canonicalPath, isOpeningCancelled, runner, suppressDisplayPathSync, modalRouteTarget, resolveNavigationTarget, syncDisplayPath]);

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

  // Leaving the shared target ends the share landing, including before the
  // share-page interceptor detours the navigation through the Gallery.
  const clearShareLanding = useCallback(() => {
    if (!shareLanding) return;
    patchModalInteractionState({ shareLanding: undefined });
  }, [shareLanding, patchModalInteractionState]);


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
    clearShareLanding();
    if (interceptLinkedNavigation?.(path)) {
      updateModalNavigationState(0);
      return;
    }
    if (reconcilePendingNavigation()) return;

    const targetRoute = resolveNavigationTarget(path);
    const routeHistoryPath = targetRoute.displayPath ?? targetRoute.href;
    writeModalNavigationState(
      modalNavigationDepthRef.current + 1,
      buildNextModalNavigationSession(routeHistoryPath),
      routeHistoryPath,
    );
    restoreModalRouterHistoryPath(modalRouterPath);
    routerRef.current.push(targetRoute.href, MODAL_ROUTE_NAVIGATION_OPTIONS);
  }, [clearShareLanding, interceptLinkedNavigation, modalRouterPath, reconcilePendingNavigation, resolveNavigationTarget, updateModalNavigationState]);

  const prefetchLinkedModalRoute = useCallback((path: string) => {
    const targetRoute = resolveNavigationTarget(path);
    prefetchFullModalRoute(routerRef.current, targetRoute.href);
  }, [resolveNavigationTarget]);

  const replaceModalRoute = useCallback<UseModalRouteSessionResult['replaceModalRoute']>((path, options) => {
    clearShareLanding();
    if (interceptLinkedNavigation?.(path)) {
      updateModalNavigationState(0);
      return;
    }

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
  }, [callBeforeReplace, clearShareLanding, interceptLinkedNavigation, replaceCurrentModalNavigationEntry, resolveNavigationTarget, updateModalNavigationState]);

  const closeModal = useCallback(() => {
    if (closeRequestedRef.current) return;
    clearShareLanding();
    callBeforeClose();

    if (cancelRouteModalOpen()) {
      closeRequestedRef.current = true;
      updateModalNavigationState(0);
      clearModalCloseToPath();
      return;
    }

    if (routeAdapter?.onClose) {
      closeRequestedRef.current = true;
      updateModalNavigationState(0);
      clearModalCloseToPath();
      routeAdapter.onClose();
      return;
    }

    if (reconcilePendingNavigation()) return;

    closeRequestedRef.current = true;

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
  }, [callBeforeClose, cancelRouteModalOpen, clearShareLanding, closeStrategy, closeToPath, reconcilePendingNavigation, routeAdapter, updateModalNavigationState]);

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
    const pendingPath = readModalNavigationPendingPath();
    const historyState = readModalNavigationHistoryState();
    const { depth, session } = !pendingPath && historyState
      && modalRoutePathSetHas(activeRoutePaths, historyState.session.currentPath)
      ? historyState
      : readModalNavigationState();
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
      writeModalNavigationState(depth, session);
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
    modalRouteTarget,
    resolveModalPath: resolveNavigationTarget,
    modalNavigationDepth,
    isOpeningCancelled,
    prefetchLinkedModalRoute,
    pushLinkedModalRoute,
    replaceModalRoute,
    closeModal,
    goBackToPreviousModalTarget,
  };
}
