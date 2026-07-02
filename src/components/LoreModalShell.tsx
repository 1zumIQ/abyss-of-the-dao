'use client';

import { ArrowLeft, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { VERSION_LABELS, type VersionKey } from '../config/versions';
import type { LoreRecord } from '../domain/lore';
import { loreEntryPath } from '../domain/loreRoute';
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
import { resolveScopedModalRoute, scheduleModalDisplayPath } from '../navigation/modalRouteTargets';
import { buildCharacterModalTermLinks, buildLoreModalTermLinks, type CharacterTermLinkSource, type LoreTermLinkSource, type ModalTermLink } from '../navigation/modalTermLinks';
import { isShareEntryPath, writeShareModalPendingTarget } from '../navigation/shareModalNavigation';
import { useModalInteraction } from './ModalInteractionProvider';
import {
  deferModalCleanup,
  lockModalPageScrollWithReplayGuard,
  type DeferredModalCleanup,
} from './modalPageScrollLock';
import { useRouteModalCoordinator } from './RouteModalCoordinator';
import { MarkdownSection } from './CharacterDetailContent';

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type LoreModalShellProps = {
  version: VersionKey;
  entry: LoreRecord;
  loreEntries: readonly LoreTermLinkSource[];
  characterLinks: readonly CharacterTermLinkSource[];
};

function focusWithoutPageScroll(element: HTMLElement | null) {
  if (!element) return;

  try {
    element.focus({ preventScroll: true });
  } catch {
    element.focus();
  }
}

function isHiddenFromModalFocus(element: HTMLElement): boolean {
  return Boolean(element.closest('[aria-hidden="true"], [inert]'));
}

function LoreInfoGrid({ entry }: { entry: LoreRecord }) {
  return (
    <dl className="c-info-grid c-lore-info-grid c-lore-modal__info-grid">
      <div>
        <dt>词条 ID</dt>
        <dd>#{entry.id}</dd>
      </div>
      <div className="c-info-grid__alias">
        <dt>关键词</dt>
        <dd>{entry.keys.length ? entry.keys.join('、') : '未载'}</dd>
      </div>
    </dl>
  );
}

function LoreModalBackButton({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="c-icon-button c-character-modal__control-btn c-character-modal__back-btn"
      aria-label="返回上一项"
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

export function LoreModalShell({
  version,
  entry,
  loreEntries,
  characterLinks,
}: LoreModalShellProps) {
  const router = useRouter();
  const routerRef = useRef(router);
  const { state: modalInteraction, patchModalInteractionState } = useModalInteraction();
  const { completeRouteModalOpen, isRouteModalOpeningCancelled } = useRouteModalCoordinator();
  const focusScopeRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const cleanupRef = useRef<DeferredModalCleanup | null>(null);
  const modalNavigationDepthRef = useRef(0);
  const [modalNavigationDepth, setModalNavigationDepth] = useState(0);
  const closeToPath = modalInteraction.closeToPath;
  const modalSequenceVersion = modalInteraction.navigationVersion ?? version;
  const modalRouteScope = useMemo(() => (
    modalInteraction.variant === 'changelog'
      ? 'changelog'
      : {
        kind: 'gallery',
        backgroundVersion: modalSequenceVersion,
        backgroundSearch: modalInteraction.backgroundSearch,
      } as const
  ), [modalInteraction.backgroundSearch, modalInteraction.variant, modalSequenceVersion]);
  const backgroundPath = versionPath(modalSequenceVersion);
  const canonicalPath = loreEntryPath(version, entry);
  const modalRouteTarget = useMemo(() => (
    resolveScopedModalRoute(canonicalPath, modalRouteScope)
  ), [canonicalPath, modalRouteScope]);
  const isOpeningCancelled = isRouteModalOpeningCancelled(
    modalRouteTarget.href,
    modalRouteTarget.displayPath,
  );
  const loreLinks = useMemo(() => buildLoreModalTermLinks(version, loreEntries), [loreEntries, version]);
  const characterModalLinks = useMemo(
    () => buildCharacterModalTermLinks(version, characterLinks),
    [characterLinks, version],
  );

  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  useBrowserLayoutEffect(() => {
    if (isOpeningCancelled) {
      router.replace(backgroundPath);
      return;
    }

    completeRouteModalOpen(modalRouteTarget.href, modalRouteTarget.displayPath);
    patchModalInteractionState({
      openingImageThumb: undefined,
      openingImageSize: undefined,
    });
  }, [backgroundPath, completeRouteModalOpen, isOpeningCancelled, modalRouteTarget.displayPath, modalRouteTarget.href, patchModalInteractionState, router]);

  useEffect(() => {
    if (isOpeningCancelled) return;
    if (typeof window !== 'undefined' && isShareEntryPath(window.location.pathname)) return;
    scheduleModalDisplayPath(canonicalPath as import('next').Route);
  }, [canonicalPath, isOpeningCancelled]);

  const updateModalNavigationState = useCallback((nextDepth: number, nextSession?: ModalNavigationSession, pendingPath?: string) => {
    const normalizedDepth = normalizeModalNavigationDepth(nextDepth);
    modalNavigationDepthRef.current = normalizedDepth;
    writeModalNavigationState(normalizedDepth, nextSession, pendingPath);
    setModalNavigationDepth(normalizedDepth);
  }, []);

  const writePendingModalNavigationState = useCallback((
    pendingDepth: number,
    pendingSession: ModalNavigationSession | undefined,
    pendingPath: string | undefined,
  ) => {
    writeModalNavigationState(pendingDepth, pendingSession, pendingPath);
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

  const pushLinkedModalRoute = useCallback((path: string) => {
    if (detourShareEntryModalNavigation(path)) return;

    if (readModalNavigationPendingPath()) {
      if (!isModalNavigationPendingStale()) return;
      const depth = reconcileStaleModalNavigationPendingState();
      modalNavigationDepthRef.current = depth;
      setModalNavigationDepth(depth);
    }

    const targetRoute = resolveScopedModalRoute(path, modalRouteScope);
    const routeHistoryPath = targetRoute.displayPath ?? targetRoute.href;
    writePendingModalNavigationState(
      modalNavigationDepthRef.current + 1,
      buildNextModalNavigationSession(routeHistoryPath),
      routeHistoryPath,
    );
    routerRef.current.push(targetRoute.href, MODAL_ROUTE_NAVIGATION_OPTIONS);
  }, [detourShareEntryModalNavigation, modalRouteScope, writePendingModalNavigationState]);

  const closeModal = useCallback(() => {
    clearShareLanding();

    if (readModalNavigationPendingPath()) {
      if (!isModalNavigationPendingStale()) return;
      const depth = reconcileStaleModalNavigationPendingState();
      modalNavigationDepthRef.current = depth;
      setModalNavigationDepth(depth);
    }

    const storedCloseToPath = closeToPath ?? readModalCloseToPath();
    if (storedCloseToPath) {
      updateModalNavigationState(0);
      clearModalCloseToPath();
      routerRef.current.replace(storedCloseToPath);
      return;
    }

    const depth = modalNavigationDepthRef.current;
    if (depth > 0 && typeof window.history.go === 'function') {
      updateModalNavigationState(0);
      window.history.go(-(depth + 1));
      return;
    }
    if (depth > 0) {
      updateModalNavigationState(0);
    }

    if (window.history.length > 1) {
      routerRef.current.back();
      return;
    }
    routerRef.current.replace(backgroundPath);
  }, [backgroundPath, clearShareLanding, closeToPath, updateModalNavigationState]);

  const goBackToPreviousModalTarget = useCallback(() => {
    if (readModalNavigationPendingPath()) {
      if (!isModalNavigationPendingStale()) return;
      const depth = reconcileStaleModalNavigationPendingState();
      modalNavigationDepthRef.current = depth;
      setModalNavigationDepth(depth);
    }

    const depth = modalNavigationDepthRef.current;
    if (depth <= 0) return;

    const nextDepth = normalizeModalNavigationDepth(depth - 1);
    const nextSession = buildPreviousModalNavigationSession();
    writePendingModalNavigationState(
      nextDepth,
      nextSession,
      nextSession.currentPath,
    );
    routerRef.current.back();
  }, [writePendingModalNavigationState]);

  const navigateToModalLink = useCallback((link: ModalTermLink) => {
    if (link.href === canonicalPath) return;
    clearShareLanding();
    pushLinkedModalRoute(link.href);
  }, [canonicalPath, clearShareLanding, pushLinkedModalRoute]);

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

  useEffect(() => {
    if (isOpeningCancelled) return undefined;

    writeModalCloseToPath(closeToPath);

    priorFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const restorePageScroll = lockModalPageScrollWithReplayGuard(cleanupRef);

    focusWithoutPageScroll(closeButtonRef.current);

    function focusableElements() {
      return Array.from(focusScopeRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? [])
        .filter((element) => (
          element.tabIndex >= 0
          && element !== dialogRef.current
          && !isHiddenFromModalFocus(element)
        ));
    }

    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeModal();
        return;
      }

      if (event.key !== 'Tab') return;

      const focusable = focusableElements();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;

      const activeElement = document.activeElement;
      if (!focusScopeRef.current?.contains(activeElement)) {
        event.preventDefault();
        if (event.shiftKey) last.focus();
        else first.focus();
      } else if (event.shiftKey && activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const priorFocus = priorFocusRef.current;
      deferModalCleanup(cleanupRef, restorePageScroll, () => focusWithoutPageScroll(priorFocus));
    };
  }, [closeModal, closeToPath, isOpeningCancelled]);

  if (isOpeningCancelled) return null;

  return (
    <div className="l-modal-backdrop" role="presentation" onMouseDown={closeModal}>
      <div ref={focusScopeRef} className="l-modal-wrapper" onMouseDown={(event) => event.stopPropagation()}>
        <section
          ref={dialogRef}
          className="c-character-modal c-character-modal--fg c-character-modal--route c-lore-modal is-idle"
          role="dialog"
          aria-modal="true"
          aria-label={entry.title}
          tabIndex={0}
        >
          <div className="c-character-modal__absolute-controls">
            <Button
              ref={closeButtonRef}
              type="button"
              variant="ghost"
              size="icon"
              className="c-icon-button c-character-modal__control-btn c-character-modal__close-btn"
              aria-label="关闭详情"
              onClick={closeModal}
            >
              <X aria-hidden="true" className="size-5" />
            </Button>
          </div>
          {modalNavigationDepth > 0 ? (
            <LoreModalBackButton onClick={goBackToPreviousModalTarget}>
              <ArrowLeft aria-hidden="true" className="size-5" />
            </LoreModalBackButton>
          ) : null}

          <div className="c-character-modal__content c-lore-modal__content">
            <div className="c-character-modal__summary c-lore-modal__summary">
              <div className="c-character-modal__header">
                <div className="c-character-modal__title-stack">
                  <div className="c-character-modal__title-row c-lore-modal__title-row">
                    <h2 className="c-lore-modal__title">{entry.title}</h2>
                    <div className="c-character-detail__meta-badges c-lore-modal__badges" aria-label="词条属性">
                      <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
                      <Badge variant="outline">{entry.category}</Badge>
                    </div>
                  </div>
                </div>
              </div>
              <LoreInfoGrid entry={entry} />
            </div>

            <div className="c-lore-modal__separator" role="separator" aria-orientation="horizontal" />

            <MarkdownSection
              value={entry.rawText}
              characterNames={[]}
              excludeNames={[]}
              characterLinks={characterModalLinks}
              loreLinks={loreLinks}
              excludeLoreTerms={[entry.title, ...entry.keys]}
              onNavigateCharacterLink={navigateToModalLink}
              onNavigateLoreLink={navigateToModalLink}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
