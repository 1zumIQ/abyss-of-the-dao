'use client';

import { type CSSProperties, type MouseEvent, type SyntheticEvent, type TouchEvent as ReactTouchEvent, type UIEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, ChevronUp, EllipsisVertical, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { VERSION_LABELS, type VersionKey } from '../config/versions';
import {
  characterPortraitAssetFor,
  hasFemalePortraitVariant,
  normalizePortraitVariant,
  type CharacterRecord,
  type PortraitVariant,
} from '../domain/character';
import { characterPath, versionPath } from '../domain/characterRoute';
import { CharacterDetailContent } from './CharacterDetailContent';
import { FavoriteButton } from './FavoriteButton';
import {
  deferModalCleanup,
  lockModalPageScrollWithReplayGuard,
  type DeferredModalCleanup,
} from './modalPageScrollLock';
import { useModalInteraction } from './ModalInteractionProvider';
import { ModalVersionSelect } from './ModalVersionSelect';
import { useRouteModalCoordinator } from './RouteModalCoordinator';
import { ShareButton } from './ShareButton';
import { useUserPreferences } from './UserPreferencesProvider';
import {
  clampModalMediaAspect,
  formatModalMediaAspect,
  getInitialModalImageAspect,
  getInitialModalMediaAspect,
  getModalImageAspect,
  isValidModalImageSize,
  type ModalImageSize,
  type ModalMediaStyle,
} from './modalMedia';
import {
  buildModalRoutePushPath,
  cleanModalRoutePath,
  resolveScopedModalRoute,
  scheduleModalDisplayPath,
} from '../navigation/modalRouteTargets';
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
import { buildLoreModalTermLinks, type LoreTermLinkSource, type ModalTermLink } from '../navigation/modalTermLinks';
import { prefetchFullRoute, prefetchModalThumbnail } from '../navigation/prefetch';
import { isShareEntryPath, writeShareModalPendingTarget } from '../navigation/shareModalNavigation';

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const MOBILE_MODAL_MAX_WIDTH_REM = 45;
const MOBILE_EXPAND_SCROLL_TOLERANCE = 2;
const MOBILE_COLLAPSE_TRANSITION_MS = 840;
const MODAL_ROUTE_SLIDE_TRANSITION_MS = 240;
const PORTRAIT_FALLBACK_RELEASE_MS = 220;
const PORTRAIT_FRAME_TRANSITION_MS = 320;
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type PortraitUrlState = {
  activeVariant: PortraitVariant;
  explicitVariant?: PortraitVariant;
  currentUrlPortrait?: string;
  normalizedUrlPortrait?: PortraitVariant;
};

type PortraitFallbackLayer = {
  image: string;
  blurImage?: string;
  isReleasing: boolean;
};

type LinkableCharacter = Pick<CharacterRecord, 'name' | 'aliases'>;

type ModalAnimationState =
  | 'is-idle'
  | 'is-exit-left'
  | 'is-exit-right'
  | 'is-enter-left'
  | 'is-enter-right'
  | 'is-resetting'
  | 'is-exit-left-swipe'
  | 'is-exit-right-swipe'
  | 'is-enter-swipe';

type CharacterModalShellProps = {
  character: CharacterRecord;
  version: VersionKey;
  linkableCharacters: readonly LinkableCharacter[];
  loreEntriesForLinks?: readonly LoreTermLinkSource[];
  availableVersions?: readonly VersionKey[];
  initialImageSize?: ModalImageSize;
};

type MissingCharacterModalShellProps = {
  name: string;
  version: VersionKey;
  availableVersions: readonly VersionKey[];
};

function canonicalCharacterForName(characters: readonly LinkableCharacter[], name: string): LinkableCharacter | undefined {
  return characters.find((item) => item.name === name || item.aliases.includes(name));
}

function resolvePortraitStateFromLocation(
  character: CharacterRecord,
  fallbackPortrait: PortraitVariant | undefined,
  fallbackShouldShare = Boolean(fallbackPortrait),
): PortraitUrlState {
  if (typeof window === 'undefined') {
    return {
      activeVariant: fallbackPortrait ?? 'male',
      explicitVariant: fallbackShouldShare ? fallbackPortrait : undefined,
    };
  }

  const currentUrlPortrait = new URLSearchParams(window.location.search).get('portrait') ?? undefined;
  const requested = normalizePortraitVariant(currentUrlPortrait) ?? fallbackPortrait;
  if (hasFemalePortraitVariant(character)) {
    return {
      activeVariant: requested ?? 'male',
      explicitVariant: normalizePortraitVariant(currentUrlPortrait) ?? (fallbackShouldShare ? fallbackPortrait : undefined),
      currentUrlPortrait,
      normalizedUrlPortrait: normalizePortraitVariant(currentUrlPortrait),
    };
  }

  if (character.gender === '男') {
    const normalizedUrlPortrait = requested === 'female' ? 'male' : requested;
    return {
      activeVariant: 'male',
      explicitVariant: normalizedUrlPortrait,
      currentUrlPortrait,
      normalizedUrlPortrait,
    };
  }

  return {
    activeVariant: 'male',
    currentUrlPortrait,
    normalizedUrlPortrait: undefined,
  };
}

function replacePortraitSearchParam(portrait: PortraitVariant | undefined) {
  if (typeof window === 'undefined') return;
  const nextUrl = new URL(window.location.href);
  if (portrait) {
    nextUrl.searchParams.set('portrait', portrait);
  } else {
    nextUrl.searchParams.delete('portrait');
  }
  window.history.replaceState(window.history.state, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
}

function characterPathWithPortrait(version: VersionKey, name: string, portrait: PortraitVariant | undefined): import('next').Route {
  const path = characterPath(version, name);
  if (!portrait) return path as import('next').Route;
  const params = new URLSearchParams();
  params.set('portrait', portrait);
  return `${path}?${params.toString()}` as import('next').Route;
}

function getMobileModalMaxWidthPx(): number {
  if (typeof window === 'undefined') return MOBILE_MODAL_MAX_WIDTH_REM * 16;
  const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return MOBILE_MODAL_MAX_WIDTH_REM * rootFontSize;
}

function isMobileModalViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth <= getMobileModalMaxWidthPx();
}

function subscribeToModalViewportChanges(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('resize', onStoreChange);
  return () => {
    window.removeEventListener('resize', onStoreChange);
  };
}

function getModalViewportServerSnapshot(): boolean {
  return false;
}

function focusWithoutPageScroll(element: HTMLElement | null) {
  if (!element) return;

  try {
    element.focus({ preventScroll: true });
  } catch {
    element.focus();
  }
}

export { cleanModalRoutePath };

function isHiddenFromModalFocus(element: HTMLElement): boolean {
  return Boolean(element.closest('[aria-hidden="true"], [inert]'));
}

export function MissingCharacterModalShell({
  name,
  version,
  availableVersions,
}: MissingCharacterModalShellProps) {
  const router = useRouter();
  const { state: modalInteraction, patchModalInteractionState } = useModalInteraction();
  const { completeRouteModalOpen, isRouteModalOpeningCancelled } = useRouteModalCoordinator();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const cleanupRef = useRef<DeferredModalCleanup | null>(null);
  const availableVersionSet = useMemo(() => new Set(availableVersions), [availableVersions]);
  const modalRouteScope = useMemo(() => (
    modalInteraction.variant === 'changelog'
      ? 'changelog'
      : {
        kind: 'gallery',
        backgroundVersion: modalInteraction.navigationVersion ?? version,
        backgroundSearch: modalInteraction.backgroundSearch,
      } as const
  ), [modalInteraction.backgroundSearch, modalInteraction.navigationVersion, modalInteraction.variant, version]);
  const closeToPath = modalInteraction.closeToPath;
  const backgroundPath = versionPath(version);
  const modalRouteTarget = useMemo(() => (
    resolveScopedModalRoute(characterPath(version, name), modalRouteScope)
  ), [modalRouteScope, name, version]);
  const isOpeningCancelled = isRouteModalOpeningCancelled(
    modalRouteTarget.href,
    modalRouteTarget.displayPath,
  );
  const clearShareLanding = useCallback(() => {
    if (!modalInteraction.shareLanding) return;
    patchModalInteractionState({ shareLanding: undefined });
  }, [modalInteraction.shareLanding, patchModalInteractionState]);

  const closeModal = useCallback(() => {
    clearShareLanding();
    clearModalNavigationState();
    const storedCloseToPath = closeToPath ?? readModalCloseToPath();
    if (storedCloseToPath) {
      clearModalCloseToPath();
      router.replace(storedCloseToPath);
      return;
    }
    if (window.history.length > 1) {
      router.back();
      return;
    }
    router.replace(backgroundPath);
  }, [backgroundPath, clearShareLanding, closeToPath, router]);

  const changeVersion = useCallback((nextVersion: VersionKey) => {
    if (nextVersion === version) return;
    if (!availableVersionSet.has(nextVersion)) return;

    clearModalNavigationState();
    clearShareLanding();
    const targetPath = characterPath(nextVersion, name);
    if (typeof window !== 'undefined' && isShareEntryPath(window.location.pathname) && closeToPath) {
      writeShareModalPendingTarget(targetPath);
      router.replace(closeToPath);
      return;
    }
    const targetRoute = resolveScopedModalRoute(targetPath, modalRouteScope);
    router.replace(targetRoute.href, MODAL_ROUTE_NAVIGATION_OPTIONS);
  }, [availableVersionSet, clearShareLanding, closeToPath, modalRouteScope, name, router, version]);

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
    scheduleModalDisplayPath(characterPath(version, name) as import('next').Route);
  }, [isOpeningCancelled, name, version]);

  useEffect(() => {
    if (isOpeningCancelled) return undefined;

    writeModalCloseToPath(closeToPath);

    const restorePageScroll = lockModalPageScrollWithReplayGuard(cleanupRef);

    focusWithoutPageScroll(closeButtonRef.current);

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closeModal();
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      deferModalCleanup(cleanupRef, restorePageScroll);
    };
  }, [closeModal, closeToPath, isOpeningCancelled]);

  if (isOpeningCancelled) return null;

  return (
    <div className="l-modal-backdrop" role="presentation" onMouseDown={closeModal}>
      <div className="l-modal-wrapper" onMouseDown={(event) => event.stopPropagation()}>
        <section
          className="c-character-modal c-character-modal--state c-character-modal--fg c-character-modal--route"
          role="dialog"
          aria-modal="true"
          aria-label={name}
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
          <div className="c-character-modal__content c-character-modal__content--state">
            <section className="c-character-modal__state" role="status" data-tone="muted">
              <div className="c-character-modal__title-row">
                <h2>{name}</h2>
                <ModalVersionSelect
                  version={version}
                  availableVersions={availableVersions}
                  onVersionChange={changeVersion}
                />
              </div>
              <p>{VERSION_LABELS[version]} 暂无{name}的人物设定</p>
            </section>
          </div>
        </section>
      </div>
    </div>
  );
}

export function CharacterModalShell({
  character,
  version,
  linkableCharacters,
  loreEntriesForLinks = [],
  availableVersions,
  initialImageSize,
}: CharacterModalShellProps) {
  const router = useRouter();
  const { state: modalInteraction, patchModalInteractionState } = useModalInteraction();
  const { completeRouteModalOpen, isRouteModalOpeningCancelled } = useRouteModalCoordinator();
  const routerRef = useRef(router);
  const focusScopeRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const imageDecodeTokenRef = useRef(0);
  const cleanupRef = useRef<DeferredModalCleanup | null>(null);
  const [modalNavigationDepth, setModalNavigationDepth] = useState(0);
  const [animState, setAnimState] = useState<ModalAnimationState>('is-idle');
  const [dragX, setDragX] = useState(0);
  const [isDraggingCard, setIsDraggingCard] = useState(false);
  const gestureType = useRef<'none' | 'horizontal' | 'vertical'>('none');
  const isMobileViewport = useSyncExternalStore(
    subscribeToModalViewportChanges,
    isMobileModalViewport,
    getModalViewportServerSnapshot,
  );
  const modalNavigationDepthRef = useRef(modalNavigationDepth);
  const { favoriteNames, toggleFavorite, defaultPortraitVariant } = useUserPreferences();
  const favorite = favoriteNames.has(character.name);
  const closeToPath = modalInteraction.closeToPath;
  const shareLanding = modalInteraction.shareLanding;
  const shareLandingPortrait = normalizePortraitVariant(shareLanding?.portrait);
  const fallbackPortrait = shareLandingPortrait ?? defaultPortraitVariant;
  const fallbackPortraitShouldShare = Boolean(shareLandingPortrait) || defaultPortraitVariant === 'female';
  const [portraitState, setPortraitState] = useState<PortraitUrlState>(() => (
    resolvePortraitStateFromLocation(character, fallbackPortrait, fallbackPortraitShouldShare)
  ));
  const portraitAsset = characterPortraitAssetFor(character, portraitState.activeVariant);
  const femalePortraitThumb = hasFemalePortraitVariant(character)
    ? characterPortraitAssetFor(character, 'female').imageThumb
    : undefined;
  const image = portraitAsset.image;
  const sharePortraitVariant = portraitState.explicitVariant;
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
  const characterRoutePath = useMemo(() => (
    characterPathWithPortrait(version, character.name, sharePortraitVariant)
  ), [character.name, sharePortraitVariant, version]);
  const modalRouteTarget = useMemo(() => (
    resolveScopedModalRoute(characterRoutePath, modalRouteScope)
  ), [characterRoutePath, modalRouteScope]);
  const loreLinks = useMemo(
    () => buildLoreModalTermLinks(version, loreEntriesForLinks),
    [loreEntriesForLinks, version],
  );
  const isOpeningCancelled = isRouteModalOpeningCancelled(
    modalRouteTarget.href,
    modalRouteTarget.displayPath,
  );
  const backgroundPathRef = useRef(backgroundPath);
  const availableVersionSet = useMemo(() => (
    availableVersions ? new Set(availableVersions) : null
  ), [availableVersions]);
  const characterFrameStateKey = `${version}:${character.id}:${character.name}`;
  const portraitImageKey = `${characterFrameStateKey}:${image ?? ''}`;
  const [previousCharacterStateKey, setPreviousCharacterStateKey] = useState(characterFrameStateKey);
  const [previousPortraitImageKey, setPreviousPortraitImageKey] = useState(portraitImageKey);
  const [imageFailed, setImageFailed] = useState(false);
  const initialSize = initialImageSize ?? portraitAsset.imageSize ?? portraitAsset.imageThumbSize;
  const [mediaAspect, setMediaAspect] = useState(() => getInitialModalMediaAspect(initialSize));
  const [imageAspect, setImageAspect] = useState(() => getInitialModalImageAspect(initialSize));
  const [isLargeImageLoaded, setIsLargeImageLoaded] = useState(false);
  const [portraitFallbackLayer, setPortraitFallbackLayer] = useState<PortraitFallbackLayer | null>(null);
  const [isPortraitSwitching, setIsPortraitSwitching] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isExpanding, setIsExpanding] = useState(false);
  const [isCollapsing, setIsCollapsing] = useState(false);
  const [selectedShareFragment, setSelectedShareFragment] = useState<string | null>(null);
  const [isShareDialogOpen, setIsShareDialogOpen] = useState(false);
  const [isActionDrawerOpen, setIsActionDrawerOpen] = useState(false);
  const [sharedMessageDismissSignal, setSharedMessageDismissSignal] = useState(0);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const routeNavigationTimeoutRef = useRef<number | null>(null);
  const portraitFallbackReleaseFrameRef = useRef<number | null>(null);
  const portraitFallbackClearTimeoutRef = useRef<number | null>(null);
  const portraitFrameTransitionTimeoutRef = useRef<number | null>(null);
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);
  const expandTransitionTimeout = useRef<number | null>(null);
  const collapseTransitionTimeout = useRef<number | null>(null);
  const anchorCache = useRef(0);
  const transitionGuard = useRef(false);
  const previewTriggerRef = useRef<HTMLButtonElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const previewCloseButtonRef = useRef<HTMLButtonElement>(null);
  const dragStart = useRef({ x: 0, y: 0 });
  const mouseDownPos = useRef({ x: 0, y: 0 });
  const previewTouchStartPos = useRef({ x: 0, y: 0 });
  const isPreviewOpenRef = useRef(isPreviewOpen);
  const isInitialPreviewFocusPassRef = useRef(true);

  useEffect(() => {
    routerRef.current = router;
    backgroundPathRef.current = backgroundPath;
  }, [backgroundPath, router]);

  useEffect(() => {
    prefetchModalThumbnail(femalePortraitThumb);
  }, [femalePortraitThumb]);

  useEffect(() => {
    let cancelled = false;
    const nextState = resolvePortraitStateFromLocation(character, fallbackPortrait, fallbackPortraitShouldShare);
    if (nextState.currentUrlPortrait !== nextState.normalizedUrlPortrait) {
      replacePortraitSearchParam(nextState.normalizedUrlPortrait);
    }
    queueMicrotask(() => {
      if (!cancelled) {
        setPortraitState(nextState);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [character, fallbackPortrait, fallbackPortraitShouldShare]);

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

  if (characterFrameStateKey !== previousCharacterStateKey) {
    setPreviousCharacterStateKey(characterFrameStateKey);
    setPreviousPortraitImageKey(portraitImageKey);
    setImageFailed(false);
    setIsLargeImageLoaded(false);
    setPortraitFallbackLayer(null);
    setIsPortraitSwitching(false);
    const nextSize = initialImageSize ?? portraitAsset.imageSize ?? portraitAsset.imageThumbSize;
    setMediaAspect(getInitialModalMediaAspect(nextSize));
    setImageAspect(getInitialModalImageAspect(nextSize));
    setIsCollapsed(false);
    setIsExpanding(false);
    setIsCollapsing(false);
    setSelectedShareFragment(null);
    setIsShareDialogOpen(false);
    setIsActionDrawerOpen(false);
    setSharedMessageDismissSignal((signal) => signal + 1);
    setIsPreviewOpen(false);
    setIsZoomed(false);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
    setAnimState('is-idle');
    setDragX(0);
    setIsDraggingCard(false);
  } else if (portraitImageKey !== previousPortraitImageKey) {
    setPreviousPortraitImageKey(portraitImageKey);
    setImageFailed(false);
    setIsLargeImageLoaded(false);
    const nextSize = portraitAsset.imageSize ?? portraitAsset.imageThumbSize;
    if (isValidModalImageSize(nextSize)) {
      setMediaAspect(getInitialModalMediaAspect(nextSize));
      setImageAspect(getInitialModalImageAspect(nextSize));
    }
  }

  useEffect(() => {
    gestureType.current = 'none';
    isPreviewOpenRef.current = false;
    isInitialPreviewFocusPassRef.current = true;
  }, [characterFrameStateKey]);

  const clearRouteNavigationTimeout = useCallback(() => {
    if (routeNavigationTimeoutRef.current == null) return;
    window.clearTimeout(routeNavigationTimeoutRef.current);
    routeNavigationTimeoutRef.current = null;
  }, []);

  const clearExpandTransition = useCallback(() => {
    if (expandTransitionTimeout.current == null) return;
    window.clearTimeout(expandTransitionTimeout.current);
    expandTransitionTimeout.current = null;
  }, []);

  const clearCollapseTransition = useCallback(() => {
    if (collapseTransitionTimeout.current == null) return;
    window.clearTimeout(collapseTransitionTimeout.current);
    collapseTransitionTimeout.current = null;
  }, []);

  const clearPortraitFallbackRelease = useCallback(() => {
    if (portraitFallbackReleaseFrameRef.current != null) {
      window.cancelAnimationFrame(portraitFallbackReleaseFrameRef.current);
      portraitFallbackReleaseFrameRef.current = null;
    }
    if (portraitFallbackClearTimeoutRef.current != null) {
      window.clearTimeout(portraitFallbackClearTimeoutRef.current);
      portraitFallbackClearTimeoutRef.current = null;
    }
  }, []);

  const clearPortraitFrameTransition = useCallback(() => {
    if (portraitFrameTransitionTimeoutRef.current == null) return;
    window.clearTimeout(portraitFrameTransitionTimeoutRef.current);
    portraitFrameTransitionTimeoutRef.current = null;
  }, []);

  const markPortraitFrameSwitching = useCallback(() => {
    clearPortraitFrameTransition();
    setIsPortraitSwitching(true);
    portraitFrameTransitionTimeoutRef.current = window.setTimeout(() => {
      portraitFrameTransitionTimeoutRef.current = null;
      setIsPortraitSwitching(false);
    }, PORTRAIT_FRAME_TRANSITION_MS);
  }, [clearPortraitFrameTransition, setIsPortraitSwitching]);

  const releasePortraitFallback = useCallback(() => {
    clearPortraitFallbackRelease();
    setPortraitFallbackLayer((layer) => (layer ? { ...layer, isReleasing: true } : layer));
    portraitFallbackClearTimeoutRef.current = window.setTimeout(() => {
      portraitFallbackClearTimeoutRef.current = null;
      setPortraitFallbackLayer(null);
    }, PORTRAIT_FALLBACK_RELEASE_MS);
  }, [clearPortraitFallbackRelease, setPortraitFallbackLayer]);

  const releasePortraitFallbackAfterPaint = useCallback(() => {
    clearPortraitFallbackRelease();
    portraitFallbackReleaseFrameRef.current = window.requestAnimationFrame(() => {
      portraitFallbackReleaseFrameRef.current = null;
      releasePortraitFallback();
    });
  }, [clearPortraitFallbackRelease, releasePortraitFallback]);

  useEffect(() => {
    return () => {
      clearRouteNavigationTimeout();
      clearExpandTransition();
      clearCollapseTransition();
      clearPortraitFallbackRelease();
      clearPortraitFrameTransition();
    };
  }, [clearCollapseTransition, clearExpandTransition, clearPortraitFallbackRelease, clearPortraitFrameTransition, clearRouteNavigationTimeout]);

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
    if (!shareLanding) return;
    patchModalInteractionState({ shareLanding: undefined });
  }, [patchModalInteractionState, shareLanding]);

  const currentVisiblePortraitImage = useCallback(() => {
    if (portraitFallbackLayer && !portraitFallbackLayer.isReleasing) {
      return portraitFallbackLayer.image;
    }
    if (isLargeImageLoaded) return portraitAsset.image;
    return portraitAsset.imageThumb || portraitAsset.image;
  }, [
    isLargeImageLoaded,
    portraitAsset.image,
    portraitAsset.imageThumb,
    portraitFallbackLayer,
  ]);

  const changePortraitVariant = useCallback((variant: PortraitVariant) => {
    const nextAsset = characterPortraitAssetFor(character, variant);
    const fallbackImage = currentVisiblePortraitImage();
    const fallbackBlurImage = portraitFallbackLayer?.blurImage ?? portraitAsset.imageThumb ?? portraitAsset.image;

    clearPortraitFallbackRelease();
    if (fallbackImage && fallbackImage !== nextAsset.image && fallbackImage !== nextAsset.imageThumb) {
      setPortraitFallbackLayer({
        image: fallbackImage,
        blurImage: fallbackBlurImage,
        isReleasing: false,
      });
      if (nextAsset.imageThumb) {
        releasePortraitFallbackAfterPaint();
      }
    } else {
      setPortraitFallbackLayer(null);
    }

    imageDecodeTokenRef.current += 1;
    setImageFailed(false);
    setIsLargeImageLoaded(false);
    markPortraitFrameSwitching();
    const nextSize = nextAsset.imageSize ?? nextAsset.imageThumbSize;
    if (isValidModalImageSize(nextSize)) {
      setMediaAspect(getInitialModalMediaAspect(nextSize));
      setImageAspect(getInitialModalImageAspect(nextSize));
    }
    setPortraitState({
      activeVariant: variant,
      explicitVariant: variant,
      currentUrlPortrait: variant,
      normalizedUrlPortrait: variant,
    });
    replacePortraitSearchParam(variant);
  }, [
    character,
    clearPortraitFallbackRelease,
    currentVisiblePortraitImage,
    portraitAsset.image,
    portraitAsset.imageThumb,
    portraitFallbackLayer?.blurImage,
    markPortraitFrameSwitching,
    releasePortraitFallbackAfterPaint,
    setImageAspect,
    setImageFailed,
    setIsLargeImageLoaded,
    setMediaAspect,
    setPortraitFallbackLayer,
  ]);

  const detourShareEntryModalNavigation = useCallback((path: string) => {
    if (typeof window === 'undefined') return false;
    if (!isShareEntryPath(window.location.pathname)) return false;

    const storedCloseToPath = closeToPath ?? readModalCloseToPath();
    if (!storedCloseToPath) return false;

    clearRouteNavigationTimeout();
    updateModalNavigationState(0);
    writeShareModalPendingTarget(path);
    routerRef.current.replace(storedCloseToPath);
    return true;
  }, [clearRouteNavigationTimeout, closeToPath, updateModalNavigationState]);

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

  const replaceModalRoute = useCallback((path: string) => {
    if (detourShareEntryModalNavigation(path)) return;

    const targetRoute = resolveScopedModalRoute(path, modalRouteScope);
    const routeHistoryPath = targetRoute.displayPath ?? targetRoute.href;
    clearRouteNavigationTimeout();
    replaceCurrentModalNavigationEntry(routeHistoryPath);
    routerRef.current.replace(targetRoute.href, MODAL_ROUTE_NAVIGATION_OPTIONS);
  }, [clearRouteNavigationTimeout, detourShareEntryModalNavigation, modalRouteScope, replaceCurrentModalNavigationEntry]);

  const replaceModalRouteAfterSwipe = useCallback((path: string, direction: 'next' | 'previous') => {
    if (animState !== 'is-idle') return;
    if (detourShareEntryModalNavigation(path)) return;

    const targetRoute = resolveScopedModalRoute(path, modalRouteScope);
    const routeHistoryPath = targetRoute.displayPath ?? targetRoute.href;

    clearRouteNavigationTimeout();
    replaceCurrentModalNavigationEntry(routeHistoryPath);
    setAnimState(direction === 'next' ? 'is-exit-left-swipe' : 'is-exit-right-swipe');
    setDragX(direction === 'next' ? -window.innerWidth : window.innerWidth);

    routeNavigationTimeoutRef.current = window.setTimeout(() => {
      routeNavigationTimeoutRef.current = null;
      routerRef.current.replace(targetRoute.href, MODAL_ROUTE_NAVIGATION_OPTIONS);
    }, MODAL_ROUTE_SLIDE_TRANSITION_MS);
  }, [animState, clearRouteNavigationTimeout, detourShareEntryModalNavigation, modalRouteScope, replaceCurrentModalNavigationEntry]);

  const closeModal = useCallback(() => {
    clearShareLanding();
    clearRouteNavigationTimeout();
    setAnimState('is-idle');
    setDragX(0);
    setIsDraggingCard(false);
    gestureType.current = 'none';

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
    routerRef.current.replace(backgroundPathRef.current);
  }, [clearRouteNavigationTimeout, clearShareLanding, closeToPath, updateModalNavigationState]);

  const goBackToPreviousModalCharacter = useCallback(() => {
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

  const navigateToCharacter = useCallback((name: string) => {
    const target = canonicalCharacterForName(linkableCharacters, name);
    if (!target || target.name === character.name) return;
    clearShareLanding();
    pushLinkedModalRoute(characterPathWithPortrait(version, target.name, sharePortraitVariant));
  }, [character.name, clearShareLanding, linkableCharacters, pushLinkedModalRoute, sharePortraitVariant, version]);

  const navigateToLoreLink = useCallback((link: ModalTermLink) => {
    clearShareLanding();
    pushLinkedModalRoute(link.href);
  }, [clearShareLanding, pushLinkedModalRoute]);

  const changeVersion = useCallback((nextVersion: VersionKey, characterName: string) => {
    if (nextVersion === version) return;
    if (availableVersionSet && !availableVersionSet.has(nextVersion)) return;
    clearShareLanding();
    replaceModalRoute(characterPathWithPortrait(nextVersion, characterName, sharePortraitVariant));
  }, [availableVersionSet, clearShareLanding, replaceModalRoute, sharePortraitVariant, version]);

  const routeNavigationEntries = modalInteraction.navigationEntries;

  const currentNavigationIndex = useMemo(
    () => {
      const exactIndex = routeNavigationEntries.findIndex((item) => (
        item.name === character.name && item.version === version
      ));
      if (exactIndex !== -1) return exactIndex;
      return routeNavigationEntries.findIndex((item) => item.name === character.name);
    },
    [character.name, routeNavigationEntries, version],
  );

  const canNavigateCharacters = routeNavigationEntries.length > 1 && modalNavigationDepth === 0;

  const previousCharacter = useMemo(() => {
    if (routeNavigationEntries.length === 0) return undefined;
    if (currentNavigationIndex === -1) {
      return routeNavigationEntries[routeNavigationEntries.length - 1];
    }
    return routeNavigationEntries[(currentNavigationIndex - 1 + routeNavigationEntries.length) % routeNavigationEntries.length];
  }, [routeNavigationEntries, currentNavigationIndex]);

  const nextCharacter = useMemo(() => {
    if (routeNavigationEntries.length === 0) return undefined;
    if (currentNavigationIndex === -1) {
      return routeNavigationEntries[0];
    }
    return routeNavigationEntries[(currentNavigationIndex + 1) % routeNavigationEntries.length];
  }, [routeNavigationEntries, currentNavigationIndex]);

  useEffect(() => {
    if (!canNavigateCharacters) return;

    const routeTargets = new Set<import('next').Route>();
    for (const target of [previousCharacter, nextCharacter]) {
      if (!target || (target.name === character.name && target.version === version)) continue;
      prefetchModalThumbnail(target.imageThumb);
      routeTargets.add(buildModalRoutePushPath(
        resolveScopedModalRoute(
          characterPathWithPortrait(target.version, target.name, sharePortraitVariant),
          modalRouteScope,
        ).href,
      ));
    }

    for (const routeTarget of routeTargets) {
      prefetchFullRoute(routerRef.current, routeTarget);
    }
  }, [canNavigateCharacters, character.name, modalRouteScope, nextCharacter, previousCharacter, sharePortraitVariant, version]);

  const navigateToPreviousCharacter = useCallback(() => {
    if (!previousCharacter) return;
    clearShareLanding();
    replaceModalRoute(characterPathWithPortrait(previousCharacter.version, previousCharacter.name, sharePortraitVariant));
  }, [clearShareLanding, previousCharacter, replaceModalRoute, sharePortraitVariant]);

  const navigateToNextCharacter = useCallback(() => {
    if (!nextCharacter) return;
    clearShareLanding();
    replaceModalRoute(characterPathWithPortrait(nextCharacter.version, nextCharacter.name, sharePortraitVariant));
  }, [clearShareLanding, nextCharacter, replaceModalRoute, sharePortraitVariant]);

  const swipeToPreviousCharacter = useCallback(() => {
    if (!previousCharacter) {
      setDragX(0);
      return;
    }
    clearShareLanding();
    replaceModalRouteAfterSwipe(characterPathWithPortrait(previousCharacter.version, previousCharacter.name, sharePortraitVariant), 'previous');
  }, [clearShareLanding, previousCharacter, replaceModalRouteAfterSwipe, sharePortraitVariant]);

  const swipeToNextCharacter = useCallback(() => {
    if (!nextCharacter) {
      setDragX(0);
      return;
    }
    clearShareLanding();
    replaceModalRouteAfterSwipe(characterPathWithPortrait(nextCharacter.version, nextCharacter.name, sharePortraitVariant), 'next');
  }, [clearShareLanding, nextCharacter, replaceModalRouteAfterSwipe, sharePortraitVariant]);

  useEffect(() => {
    if (isOpeningCancelled) return;
    if (typeof window !== 'undefined' && isShareEntryPath(window.location.pathname)) return;
    scheduleModalDisplayPath(characterRoutePath);
  }, [characterRoutePath, isOpeningCancelled]);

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
      const depth = reconcileStaleModalNavigationPendingState();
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

  const computeAnchor = useCallback(() => {
    const summary = summaryRef.current;
    const content = contentRef.current;
    if (!summary || !content) return 0;
    const contentPaddingTop = Number.parseFloat(getComputedStyle(content).paddingTop) || 0;
    return summary.offsetHeight + contentPaddingTop;
  }, []);

  const updateAnchorCache = useCallback(() => {
    anchorCache.current = computeAnchor();
    return anchorCache.current;
  }, [computeAnchor]);

  const getMobileSummaryAnchor = useCallback(() => {
    return anchorCache.current || computeAnchor();
  }, [computeAnchor]);

  const focusDialogOutsideSummary = useCallback(() => {
    const activeElement = document.activeElement;
    if (
      activeElement instanceof HTMLElement &&
      (summaryRef.current?.contains(activeElement) || activeElement === closeButtonRef.current)
    ) {
      dialogRef.current?.focus({ preventScroll: true });
    }
  }, []);

  const snapContentToDetailsAnchor = useCallback((behavior: ScrollBehavior = 'auto') => {
    const content = contentRef.current;
    const anchor = updateAnchorCache();
    if (!content || anchor <= 0) return;

    content.style.setProperty('--modal-summary-anchor', `${anchor}px`);
    if (content.scrollTop > anchor) return;

    if (typeof content.scrollTo === 'function') {
      try {
        content.scrollTo({ top: anchor, behavior });
        if (behavior === 'auto') content.scrollTop = anchor;
        return;
      } catch {
        // Fall back for DOM implementations without smooth scroll options.
      }
    }
    content.scrollTop = anchor;
  }, [updateAnchorCache]);

  const snapContentToFirstAnchor = useCallback(() => {
    const content = contentRef.current;
    if (!content) return;

    if (typeof content.scrollTo === 'function') {
      try {
        content.scrollTo({ top: 0, behavior: 'auto' });
      } catch {
        content.scrollTop = 0;
      }
    } else {
      content.scrollTop = 0;
    }

    content.scrollTop = 0;
  }, []);

  const dismissSharedMessagePopover = useCallback(() => {
    setSharedMessageDismissSignal((signal) => signal + 1);
  }, [setSharedMessageDismissSignal]);

  const collapseToDetailsAnchor = useCallback(() => {
    if (transitionGuard.current || isCollapsing || isExpanding) return;
    transitionGuard.current = true;
    window.setTimeout(() => {
      transitionGuard.current = false;
    }, MOBILE_COLLAPSE_TRANSITION_MS);
    clearCollapseTransition();
    clearExpandTransition();
    setIsExpanding(false);
    setIsCollapsing(true);
    dismissSharedMessagePopover();
    focusDialogOutsideSummary();

    snapContentToDetailsAnchor('auto');
    setIsCollapsed(true);

    collapseTransitionTimeout.current = window.setTimeout(() => {
      setIsCollapsing(false);
      collapseTransitionTimeout.current = null;
      snapContentToDetailsAnchor('auto');
    }, MOBILE_COLLAPSE_TRANSITION_MS);
  }, [clearCollapseTransition, clearExpandTransition, dismissSharedMessagePopover, focusDialogOutsideSummary, isCollapsing, isExpanding, setIsCollapsed, setIsCollapsing, setIsExpanding, snapContentToDetailsAnchor]);

  const expandToFirstAnchor = useCallback(() => {
    if (transitionGuard.current || isCollapsing || isExpanding) return;
    transitionGuard.current = true;
    window.setTimeout(() => {
      transitionGuard.current = false;
    }, MOBILE_COLLAPSE_TRANSITION_MS);
    clearCollapseTransition();
    clearExpandTransition();
    snapContentToFirstAnchor();
    setIsExpanding(true);
    setIsCollapsed(false);
    dismissSharedMessagePopover();

    expandTransitionTimeout.current = window.setTimeout(() => {
      setIsExpanding(false);
      expandTransitionTimeout.current = null;
      snapContentToFirstAnchor();
    }, MOBILE_COLLAPSE_TRANSITION_MS);
  }, [clearCollapseTransition, clearExpandTransition, dismissSharedMessagePopover, isCollapsing, isExpanding, setIsCollapsed, setIsExpanding, snapContentToFirstAnchor]);

  const getMobileCollapseThreshold = useCallback(() => {
    const summary = summaryRef.current;
    const content = contentRef.current;
    if (!summary || !content) return 15;
    const summaryHeight = summary.offsetHeight;
    const viewportHeight = content.clientHeight;
    const contentPaddingTop = Number.parseFloat(getComputedStyle(content).paddingTop) || 0;
    return Math.max(15, summaryHeight + contentPaddingTop - viewportHeight);
  }, []);

  const hasReachedDetailsAnchor = useCallback(
    (scrollTop: number) => {
      const threshold = getMobileCollapseThreshold();
      return scrollTop >= threshold - 4;
    },
    [getMobileCollapseThreshold],
  );

  const moveExpandedAnchor = useCallback(
    (deltaY: number) => {
      const content = contentRef.current;
      if (!content || deltaY <= 0 || isCollapsing || isExpanding) return false;
      const anchor = getMobileSummaryAnchor();
      if (anchor <= 0) return false;

      content.scrollTop = Math.min(anchor, content.scrollTop + deltaY);
      if (hasReachedDetailsAnchor(content.scrollTop)) {
        collapseToDetailsAnchor();
      }
      return true;
    },
    [collapseToDetailsAnchor, getMobileSummaryAnchor, hasReachedDetailsAnchor, isCollapsing, isExpanding],
  );

  const handleMobileTouchStart = useCallback((event: TouchEvent) => {
    if (!isMobileModalViewport()) return;
    touchStartX.current = event.touches[0].clientX;
    touchStartY.current = event.touches[0].clientY;
    gestureType.current = 'none';
    setIsDraggingCard(false);
  }, []);

  const handleMobileTouchMove = useCallback((event: TouchEvent) => {
    if (!isMobileModalViewport()) return;
    if (isCollapsing || isExpanding) {
      if (event.cancelable) event.preventDefault();
      return;
    }

    const touchX = event.touches[0].clientX;
    const touchY = event.touches[0].clientY;
    const diffX = touchX - touchStartX.current;
    const diffY = touchY - touchStartY.current;

    if (gestureType.current === 'none') {
      const absX = Math.abs(diffX);
      const absY = Math.abs(diffY);
      if (absX > 10 || absY > 10) {
        if (absX > absY) {
          gestureType.current = 'horizontal';
          if (canNavigateCharacters) {
            setIsDraggingCard(true);
          }
        } else {
          gestureType.current = 'vertical';
        }
      }
    }

    if (gestureType.current === 'horizontal') {
      if (canNavigateCharacters) {
        setDragX(diffX);
        if (event.cancelable) event.preventDefault();
      }
      return;
    }

    if (gestureType.current === 'vertical') {
      const diffYScroll = touchStartY.current - touchY;

      if (!isCollapsed && diffYScroll > 0 && moveExpandedAnchor(diffYScroll)) {
        if (event.cancelable) event.preventDefault();
        touchStartY.current = touchY;
      } else if (isCollapsed && diffYScroll < -15) {
        const scrollTop = contentRef.current?.scrollTop ?? 0;
        if (scrollTop <= MOBILE_EXPAND_SCROLL_TOLERANCE || scrollTop + diffYScroll <= MOBILE_EXPAND_SCROLL_TOLERANCE) {
          expandToFirstAnchor();
          if (event.cancelable) event.preventDefault();
          touchStartY.current = touchY;
        }
      }
    }
  }, [canNavigateCharacters, expandToFirstAnchor, isCollapsed, isCollapsing, isExpanding, moveExpandedAnchor]);

  const handleMobileTouchEnd = useCallback((_event: TouchEvent) => {
    const wasHorizontal = gestureType.current === 'horizontal';
    setIsDraggingCard(false);
    gestureType.current = 'none';

    if (!isMobileModalViewport() || isCollapsing || isExpanding) {
      setDragX(0);
      return;
    }

    if (wasHorizontal) {
      if (!canNavigateCharacters) {
        setDragX(0);
        return;
      }
      const threshold = 120;
      if (dragX < -threshold) {
        swipeToNextCharacter();
      } else if (dragX > threshold) {
        swipeToPreviousCharacter();
      } else {
        setAnimState('is-resetting');
        setDragX(0);
        window.setTimeout(() => {
          setAnimState('is-idle');
        }, 200);
      }
      return;
    }

    setDragX(0);
  }, [canNavigateCharacters, dragX, isCollapsing, isExpanding, swipeToNextCharacter, swipeToPreviousCharacter]);

  const handleMobileWheel = useCallback((event: WheelEvent) => {
    if (!isMobileModalViewport()) return;
    if (isCollapsing || isExpanding) {
      if (event.cancelable) event.preventDefault();
      return;
    }

    if (!isCollapsed && event.deltaY > 0 && moveExpandedAnchor(event.deltaY)) {
      if (event.cancelable) event.preventDefault();
    } else if (isCollapsed && event.deltaY < 0) {
      const scrollTop = contentRef.current?.scrollTop ?? 0;
      if (scrollTop <= MOBILE_EXPAND_SCROLL_TOLERANCE || scrollTop + event.deltaY <= MOBILE_EXPAND_SCROLL_TOLERANCE) {
        expandToFirstAnchor();
        if (event.cancelable) event.preventDefault();
      }
    }
  }, [expandToFirstAnchor, isCollapsed, isCollapsing, isExpanding, moveExpandedAnchor]);

  const handleMobileScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    if (!isMobileModalViewport() || isCollapsing || isExpanding) return;
    const scrollTop = event.currentTarget.scrollTop;
    if (!isCollapsed && hasReachedDetailsAnchor(scrollTop)) {
      collapseToDetailsAnchor();
    } else if (isCollapsed && scrollTop <= MOBILE_EXPAND_SCROLL_TOLERANCE) {
      expandToFirstAnchor();
    }
  }, [collapseToDetailsAnchor, expandToFirstAnchor, hasReachedDetailsAnchor, isCollapsed, isCollapsing, isExpanding]);

  const syncModalImageSize = useCallback((imageElement: HTMLImageElement | null) => {
    if (!imageElement || !imageElement.complete || imageElement.naturalWidth <= 0 || imageElement.naturalHeight <= 0) {
      return;
    }

    const decodeToken = imageDecodeTokenRef.current + 1;
    const decodedSource = imageElement.currentSrc || imageElement.src;
    imageDecodeTokenRef.current = decodeToken;

    const commitDecodedImage = () => {
      if (imageDecodeTokenRef.current !== decodeToken || imgRef.current !== imageElement) return;
      if ((imageElement.currentSrc || imageElement.src) !== decodedSource) return;
      if (!imageElement.complete || imageElement.naturalWidth <= 0 || imageElement.naturalHeight <= 0) return;

      const { naturalWidth, naturalHeight } = imageElement;
      setMediaAspect(clampModalMediaAspect(naturalWidth, naturalHeight));
      setImageAspect(getModalImageAspect(naturalWidth, naturalHeight));
      setIsLargeImageLoaded(true);
      releasePortraitFallback();
    };

    if (typeof imageElement.decode === 'function') {
      void imageElement.decode().then(commitDecodedImage, commitDecodedImage);
      return;
    }

    commitDecodedImage();
  }, [releasePortraitFallback, setImageAspect, setIsLargeImageLoaded, setMediaAspect]);

  useEffect(() => {
    syncModalImageSize(imgRef.current);
  }, [portraitImageKey, image, imageFailed, syncModalImageSize]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    dialog.addEventListener('touchstart', handleMobileTouchStart, { passive: false });
    dialog.addEventListener('touchmove', handleMobileTouchMove, { passive: false });
    dialog.addEventListener('touchend', handleMobileTouchEnd, { passive: false });
    dialog.addEventListener('wheel', handleMobileWheel, { passive: false });

    return () => {
      dialog.removeEventListener('touchstart', handleMobileTouchStart);
      dialog.removeEventListener('touchmove', handleMobileTouchMove);
      dialog.removeEventListener('touchend', handleMobileTouchEnd);
      dialog.removeEventListener('wheel', handleMobileWheel);
    };
  }, [handleMobileTouchEnd, handleMobileTouchMove, handleMobileTouchStart, handleMobileWheel]);

  function handleImageLoad(event: SyntheticEvent<HTMLImageElement>) {
    syncModalImageSize(event.currentTarget);
  }

  function handleImageError() {
    imageDecodeTokenRef.current += 1;
    setImageFailed(true);
    const fallbackSize = initialImageSize ?? portraitAsset.imageSize ?? portraitAsset.imageThumbSize;
    setMediaAspect(getInitialModalMediaAspect(fallbackSize));
    setImageAspect(getInitialModalImageAspect(fallbackSize));
  }

  const closePreview = useCallback(() => {
    setIsPreviewOpen(false);
    setIsZoomed(false);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
  }, [setIsDragging, setIsPreviewOpen, setIsZoomed, setPan]);

  const handlePreviewImageMouseDown = useCallback((event: MouseEvent<HTMLImageElement>) => {
    mouseDownPos.current = { x: event.clientX, y: event.clientY };
    if (!isZoomed) return;
    event.preventDefault();
    setIsDragging(true);
    dragStart.current = { x: event.clientX - pan.x, y: event.clientY - pan.y };
  }, [isZoomed, pan.x, pan.y, setIsDragging]);

  const handlePreviewImageMouseMove = useCallback((event: MouseEvent<HTMLImageElement>) => {
    if (!isDragging) return;
    const newX = event.clientX - dragStart.current.x;
    const newY = event.clientY - dragStart.current.y;
    setPan({ x: newX, y: newY });
  }, [isDragging, setPan]);

  const handlePreviewImageMouseUp = useCallback((event: MouseEvent<HTMLImageElement>) => {
    setIsDragging(false);
    const deltaX = event.clientX - mouseDownPos.current.x;
    const deltaY = event.clientY - mouseDownPos.current.y;
    const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);

    if (distance < 5) {
      if (isZoomed) {
        setIsZoomed(false);
        setPan({ x: 0, y: 0 });
      } else {
        setIsZoomed(true);
      }
    }
  }, [isZoomed, setIsDragging, setIsZoomed, setPan]);

  const handlePreviewImageTouchStart = useCallback((event: ReactTouchEvent<HTMLImageElement>) => {
    event.preventDefault();
    const touch = event.touches[0];
    previewTouchStartPos.current = { x: touch.clientX, y: touch.clientY };
    if (!isZoomed) return;
    setIsDragging(true);
    dragStart.current = { x: touch.clientX - pan.x, y: touch.clientY - pan.y };
  }, [isZoomed, pan.x, pan.y, setIsDragging]);

  const handlePreviewImageTouchMove = useCallback((event: ReactTouchEvent<HTMLImageElement>) => {
    event.preventDefault();
    if (!isDragging) return;
    const touch = event.touches[0];
    const newX = touch.clientX - dragStart.current.x;
    const newY = touch.clientY - dragStart.current.y;
    setPan({ x: newX, y: newY });
  }, [isDragging, setPan]);

  const handlePreviewImageTouchEnd = useCallback((event: ReactTouchEvent<HTMLImageElement>) => {
    event.preventDefault();
    setIsDragging(false);

    if (event.changedTouches.length <= 0) return;

    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - previewTouchStartPos.current.x;
    const deltaY = touch.clientY - previewTouchStartPos.current.y;
    const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);

    if (distance < 5) {
      if (isZoomed) {
        setIsZoomed(false);
        setPan({ x: 0, y: 0 });
      } else {
        setIsZoomed(true);
      }
    }
  }, [isZoomed, setIsDragging, setIsZoomed, setPan]);

  const isTouchDevice = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  }, []);

  const previewTipText = useMemo(() => {
    if (isTouchDevice) {
      return isZoomed ? '单指拖拽可移动图片，轻触图片缩小' : '轻触图片放大，轻触背景关闭';
    }
    return isZoomed ? '拖拽可移动图片，点击图片缩小' : '点击图片放大，点击背景关闭';
  }, [isTouchDevice, isZoomed]);

  useEffect(() => {
    isPreviewOpenRef.current = isPreviewOpen;
  }, [isPreviewOpen]);

  useEffect(() => {
    if (isInitialPreviewFocusPassRef.current) {
      isInitialPreviewFocusPassRef.current = false;
      return;
    }

    if (isPreviewOpen) {
      focusWithoutPageScroll(previewCloseButtonRef.current);
      return;
    }

    focusWithoutPageScroll(previewTriggerRef.current);
  }, [isPreviewOpen]);

  useEffect(() => {
    if (isOpeningCancelled) return undefined;

    writeModalCloseToPath(closeToPath);

    priorFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const restorePageScroll = lockModalPageScrollWithReplayGuard(cleanupRef);

    focusWithoutPageScroll(closeButtonRef.current);

    function focusableElements() {
      if (isPreviewOpenRef.current) {
        return Array.from(previewRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? [])
          .filter((element) => element.tabIndex >= 0);
      }

      return Array.from(focusScopeRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? [])
        .filter((element) => (
          element.tabIndex >= 0
          && element !== dialogRef.current
          && !isHiddenFromModalFocus(element)
        ));
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (isPreviewOpenRef.current) {
          closePreview();
          return;
        }
        closeModal();
        return;
      }

      if (event.key !== 'Tab') return;

      const focusable = focusableElements();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;

      const activeElement = document.activeElement;
      const activeContainer = isPreviewOpenRef.current ? previewRef.current : focusScopeRef.current;

      if (!activeContainer?.contains(activeElement)) {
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
  }, [closeModal, closePreview, closeToPath, isOpeningCancelled]);

  const desktopNavigationHidden = isMobileViewport;
  const shareFragment = selectedShareFragment?.trim();
  const isFragmentShare = Boolean(shareFragment);
  const mediaStyle: ModalMediaStyle = {
    '--modal-media-aspect': formatModalMediaAspect(mediaAspect),
    '--modal-image-aspect': formatModalMediaAspect(imageAspect),
    '--modal-image-height-ratio': formatModalMediaAspect(1 / imageAspect),
  };
  const fgStyle: CSSProperties = isMobileViewport && (
    isDraggingCard
    || animState === 'is-resetting'
    || animState === 'is-exit-left-swipe'
    || animState === 'is-exit-right-swipe'
  )
    ? {
        transform: `translateX(${dragX}px) rotate(${dragX * 0.04}deg)`,
        opacity: 1 - Math.abs(dragX) / (window.innerWidth * 1.5),
        transition: isDraggingCard
          ? 'none'
          : animState === 'is-resetting'
            ? 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease'
            : 'transform 0.24s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.24s ease',
      }
    : {};
  const modalClassName = [
    'c-character-modal',
    'c-character-modal--fg',
    'c-character-modal--route',
    isCollapsed && 'is-collapsed',
    isExpanding && 'is-expanding',
    isPortraitSwitching && 'is-portrait-switching',
    animState !== 'is-resetting'
      && animState !== 'is-exit-left-swipe'
      && animState !== 'is-exit-right-swipe'
      && animState,
  ].filter(Boolean).join(' ');
  const mobileActionMenu = (
    <div className="c-character-modal__mobile-action-menu">
      <div
        id="c-character-modal__action-drawer"
        className="c-character-modal__action-drawer"
        data-open={isActionDrawerOpen ? 'true' : 'false'}
        aria-hidden={!isActionDrawerOpen}
        inert={!isActionDrawerOpen ? true : undefined}
      >
        <ShareButton
          characterName={character.name}
          fragment={shareFragment}
          version={version}
          portrait={sharePortraitVariant}
          triggerLabel={isFragmentShare ? '分享选中设定片段' : '分享'}
          triggerClassName={`c-icon-button c-character-modal__control-btn${isFragmentShare ? ' is-share-fragment-active' : ''}`}
          dialogTitle={isFragmentShare ? `分享 ${character.name} 的设定片段` : undefined}
          preserveSelection={isFragmentShare}
          onOpenChange={(open) => {
            setIsShareDialogOpen(open);
            if (open) setIsActionDrawerOpen(false);
          }}
        />
        <FavoriteButton
          characterName={character.name}
          favorite={favorite}
          onToggleFavorite={toggleFavorite}
          className="c-character-modal__control-btn"
        />
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={`c-icon-button c-character-modal__control-btn c-character-modal__action-drawer-trigger${isActionDrawerOpen ? ' is-open' : ''}`}
        aria-label={isActionDrawerOpen ? '关闭操作菜单' : '更多操作'}
        aria-expanded={isActionDrawerOpen}
        aria-controls="c-character-modal__action-drawer"
        onClick={(event) => {
          event.stopPropagation();
          setIsActionDrawerOpen((open) => !open);
        }}
      >
        <EllipsisVertical aria-hidden="true" className="size-5 c-character-modal__action-drawer-icon c-character-modal__action-drawer-icon--more" />
        <X aria-hidden="true" className="size-5 c-character-modal__action-drawer-icon c-character-modal__action-drawer-icon--close" />
      </Button>
    </div>
  );
  const handleCardMouseDown = (event: MouseEvent<HTMLElement>) => {
    if (!isActionDrawerOpen) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('.c-character-modal__mobile-action-menu')) return;
    if (target.closest('.c-character-modal__action-drawer')) return;
    setIsActionDrawerOpen(false);
  };

  if (isOpeningCancelled) return null;

  return (
    <div className="l-modal-backdrop" role="presentation" onMouseDown={closeModal}>
      <div ref={focusScopeRef} className="l-modal-wrapper" onMouseDown={(event) => event.stopPropagation()}>
        <section
          ref={dialogRef}
          className={modalClassName}
          style={{ ...mediaStyle, ...fgStyle }}
          role="dialog"
          aria-modal="true"
          aria-label={character.name}
          tabIndex={0}
          onMouseDown={handleCardMouseDown}
        >
          <div className="c-character-modal__absolute-controls">
            <span className="c-desktop-only" aria-hidden={isMobileViewport} inert={isMobileViewport ? true : undefined}>
              <ShareButton
                characterName={character.name}
                fragment={shareFragment}
                version={version}
                portrait={sharePortraitVariant}
                triggerLabel={isFragmentShare ? '分享选中设定片段' : '分享'}
                triggerClassName={`c-icon-button c-character-modal__control-btn${isFragmentShare ? ' is-share-fragment-active' : ''}`}
                dialogTitle={isFragmentShare ? `分享 ${character.name} 的设定片段` : undefined}
                preserveSelection={isFragmentShare}
                onOpenChange={(open) => {
                  setIsShareDialogOpen(open);
                  if (open) setIsActionDrawerOpen(false);
                }}
              />
            </span>
            <span className="c-desktop-only" aria-hidden={isMobileViewport} inert={isMobileViewport ? true : undefined}>
              <FavoriteButton
                characterName={character.name}
                favorite={favorite}
                onToggleFavorite={toggleFavorite}
                className="c-character-modal__control-btn"
              />
            </span>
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
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="c-icon-button c-character-modal__control-btn c-character-modal__back-btn"
              aria-label="返回上一角色"
              onClick={goBackToPreviousModalCharacter}
            >
              <ArrowLeft aria-hidden="true" className="size-5" />
            </Button>
          ) : null}
          <CharacterDetailContent
            character={character}
            version={version}
            linkableCharacters={linkableCharacters}
            favorite={favorite}
            onToggleFavorite={toggleFavorite}
            onVersionChange={changeVersion}
            availableVersions={availableVersions}
            onNavigate={navigateToCharacter}
            onNavigateLoreLink={navigateToLoreLink}
            loreLinks={loreLinks}
            shareLanding={shareLanding}
            onFragmentSelectionChange={setSelectedShareFragment}
            isFragmentShareOpen={isShareDialogOpen}
            sharedMessageDismissSignal={sharedMessageDismissSignal}
            showDesktopActions={false}
            mediaStyle={mediaStyle}
            imageFailed={imageFailed}
            imageRef={imgRef}
            imagePreviewButtonRef={previewTriggerRef}
            onImageLoad={handleImageLoad}
            onImageError={handleImageError}
            onOpenImagePreview={() => setIsPreviewOpen(true)}
            isLargeImageLoaded={isLargeImageLoaded}
            contentRef={contentRef}
            contentClassName={(isCollapsing || isExpanding) ? 'is-transitioning' : undefined}
            onContentScroll={handleMobileScroll}
            summaryRef={summaryRef}
            mobileActionMenu={mobileActionMenu}
            activePortraitVariant={portraitState.activeVariant}
            sharePortraitVariant={sharePortraitVariant}
            onPortraitVariantChange={changePortraitVariant}
            portraitFallbackLayer={portraitFallbackLayer}
          />
        </section>
        <button
          type="button"
          className="c-modal-wrapper__desktop-nav-btn c-modal-wrapper__desktop-nav-btn--prev"
          onClick={navigateToPreviousCharacter}
          disabled={!canNavigateCharacters}
          aria-label="上一个角色"
          aria-hidden={desktopNavigationHidden}
          tabIndex={desktopNavigationHidden ? -1 : 0}
        >
          <ChevronLeft aria-hidden="true" className="w-6 h-6" />
        </button>
        <button
          type="button"
          className="c-modal-wrapper__desktop-nav-btn c-modal-wrapper__desktop-nav-btn--next"
          onClick={navigateToNextCharacter}
          disabled={!canNavigateCharacters}
          aria-label="下一个角色"
          aria-hidden={desktopNavigationHidden}
          tabIndex={desktopNavigationHidden ? -1 : 0}
        >
          <ChevronRight aria-hidden="true" className="w-6 h-6" />
        </button>
      </div>
      {!isCollapsed ? (
        <button
          type="button"
          className="c-character-modal__mobile-scroll-arrow-container"
          aria-label="展开详情"
          onMouseDown={(event) => event.stopPropagation()}
          onTouchStart={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            collapseToDetailsAnchor();
          }}
        >
          <ChevronUp aria-hidden="true" className="c-character-modal__mobile-scroll-arrow" />
        </button>
      ) : null}
      {isPreviewOpen && image && !imageFailed ? (
        <div
          ref={previewRef}
          className="c-image-preview-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={`${character.name} 图片预览`}
          onMouseDown={(event) => {
            event.stopPropagation();
            if (event.target === event.currentTarget) {
              closePreview();
            }
          }}
        >
          <Button
            ref={previewCloseButtonRef}
            type="button"
            variant="ghost"
            size="icon"
            className="c-icon-button c-image-preview-overlay__close-btn"
            aria-label="关闭预览"
            onClick={closePreview}
          >
            <X aria-hidden="true" className="size-5" />
          </Button>

          <div
            className="c-image-preview-overlay__image-container"
            onMouseDown={(event) => {
              event.stopPropagation();
              if (event.target === event.currentTarget) {
                closePreview();
              }
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={image}
              alt={character.name}
              className={`c-image-preview-overlay__img ${isZoomed ? 'is-zoomed' : ''} ${isDragging ? 'is-dragging' : ''}`}
              style={{
                transform: isZoomed ? `translate(${pan.x}px, ${pan.y}px) scale(2)` : undefined,
              }}
              onMouseDown={handlePreviewImageMouseDown}
              onMouseMove={handlePreviewImageMouseMove}
              onMouseUp={handlePreviewImageMouseUp}
              onTouchStart={handlePreviewImageTouchStart}
              onTouchMove={handlePreviewImageTouchMove}
              onTouchEnd={handlePreviewImageTouchEnd}
              draggable={false}
            />
          </div>

          <div className="c-image-preview-overlay__tip">
            {previewTipText}
          </div>
        </div>
      ) : null}
    </div>
  );
}
