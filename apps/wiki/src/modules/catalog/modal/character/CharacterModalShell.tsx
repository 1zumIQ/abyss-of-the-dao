'use client';

import { Button } from '@daoyuan/ui/button';
import { type CSSProperties, type MouseEvent, type TouchEvent as ReactTouchEvent, type UIEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, ChevronUp, EllipsisVertical, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { ActionDrawer } from '@/shared/ui/ActionDrawer';
import {
  VERSION_LABELS,
  type VersionKey,
} from '@daoyuan/catalog/versioning';
import {
  characterPrimaryPortraitFor,
  hasFemalePortraitVariant,
  hasSpecialPortraitVariant,
  normalizePortraitVariant,
  type CharacterRecord,
  type PortraitVariant,
} from '@daoyuan/catalog/character/domain';
import { characterPath } from '@daoyuan/catalog/character/routes';
import {
  characterPathWithPortrait,
  replacePortraitSearchParam,
  resolvePortraitRouteStateFromLocation,
  type PortraitRouteState,
} from '@daoyuan/catalog/character/routes';
import { CharacterApplausePill } from '@/modules/catalog/applause/ui';
import { TextAvatar } from '@/modules/catalog/character/ui';
import { ProgressiveImage } from '@/platform/image/client';
import { CharacterDetailContent } from './CharacterDetailContent';
import { prefetchCharacterPortraitThumbnails } from './prefetch-character-portrait-thumbnails';
import { EmbedWikiLink } from '../ui/EmbedWikiLink';
import { FavoriteButton } from '@/modules/catalog/preferences/ui/FavoriteButton';
import {
  focusWithoutPageScroll,
  ModalBackdrop,
  useModalFocusContainment,
  useModalInteraction,
  useRouteModalOpeningState,
} from '@/modules/catalog/modal/client';
import { ModalVersionSelect } from './ModalVersionSelect';
import { ShareButton } from '@/modules/catalog/sharing/ui';
import { useUserPreferences } from '@/modules/catalog/preferences/client';
import { resolvePreferredPortraitVariant } from '@/modules/catalog/preferences/domain';
import { useModalRouteSession } from '@/modules/catalog/modal/client';
import {
  formatModalMediaAspect,
  getInitialModalImageAspect,
  getInitialModalMediaAspect,
  type ModalMediaStyle,
} from '@/modules/catalog/modal/client';
import {
  cleanModalRoutePath,
} from '@/modules/catalog/modal/routes';
import { buildLoreTermLinks, type CatalogTermLink, type LoreTermLinkSource } from '@daoyuan/catalog/terms/domain';
import {
  DAO_TERM_POPOVER_OPEN_EVENT,
  removeMountedTermPopovers,
} from '@daoyuan/catalog/terms/popover';
import { prefetchFullModalRoute } from '@/modules/catalog/modal/client';
import { resolveModalCharacterSequence } from '@/modules/catalog/modal/contracts';
import type { ModalSurfaceRouteAdapter } from '@/modules/catalog/modal/contracts';
import { resolveModalSurface, type ModalSurfaceName } from '../ui/modal-surface';
import { useApplauseCharacterConsumer } from '@/modules/catalog/applause/client/ApplauseProvider';
import { ApplauseCoreBoundary } from '@/modules/catalog/applause/client/ApplauseCoreBoundary';

const MOBILE_MODAL_MAX_WIDTH_REM = 45;
const MOBILE_EXPAND_SCROLL_TOLERANCE = 2;
const MOBILE_COLLAPSE_TRANSITION_MS = 840;
const MODAL_ROUTE_SLIDE_TRANSITION_MS = 240;
/* Mirrors the is-closing exit animation in media-preview.css; timer unmounts the overlay after it. */
const IMAGE_PREVIEW_EXIT_MS = 220;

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
  surface: ModalSurfaceName;
  routeAdapter?: ModalSurfaceRouteAdapter;
};

type MissingCharacterModalShellProps = {
  name: string;
  version: VersionKey;
  availableVersions: readonly VersionKey[];
  surface: ModalSurfaceName;
  routeAdapter?: ModalSurfaceRouteAdapter;
};

function canonicalCharacterForName(characters: readonly LinkableCharacter[], name: string): LinkableCharacter | undefined {
  return characters.find((item) => item.name === name || item.aliases.includes(name));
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

export { cleanModalRoutePath };

export function MissingCharacterModalShell({
  name,
  version,
  availableVersions,
  surface,
  routeAdapter: routeAdapterOverride,
}: MissingCharacterModalShellProps) {
  const focusScopeRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const availableVersionSet = useMemo(() => new Set(availableVersions), [availableVersions]);
  const canonicalPath = characterPath(version, name) as import('next').Route;
  const { routeAdapter: surfaceRouteAdapter } = resolveModalSurface(surface);
  const routeAdapter = routeAdapterOverride ?? surfaceRouteAdapter;
  const {
    modalNavigationDepth,
    isOpeningCancelled,
    clearShareLanding,
    replaceModalRoute,
    closeModal,
    goBackToPreviousModalTarget,
  } = useModalRouteSession({
    version,
    canonicalPath,
    routeAdapter,
  });

  const changeVersion = useCallback((nextVersion: VersionKey) => {
    if (nextVersion === version) return;
    if (!availableVersionSet.has(nextVersion)) return;

    clearShareLanding();
    replaceModalRoute(characterPath(nextVersion, name));
  }, [availableVersionSet, clearShareLanding, name, replaceModalRoute, version]);

  useModalFocusContainment({
    scopeRef: focusScopeRef,
    dialogRef,
    initialFocusRef: closeButtonRef,
    enabled: !isOpeningCancelled,
    onEscape: closeModal,
  });

  if (isOpeningCancelled) return null;

  return (
    <ModalBackdrop onDismiss={closeModal}>
      <div ref={focusScopeRef} className="l-modal-wrapper">
        <section
          ref={dialogRef}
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
          {modalNavigationDepth > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="c-icon-button c-character-modal__control-btn c-character-modal__back-btn"
              aria-label="返回上一项"
              onClick={goBackToPreviousModalTarget}
            >
              <ArrowLeft aria-hidden="true" className="size-5" />
            </Button>
          ) : null}
          <div className="c-character-modal__content c-character-modal__content--state c-scroll-region">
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
    </ModalBackdrop>
  );
}

export function CharacterModalShell(props: CharacterModalShellProps) {
  return (
    <ApplauseCoreBoundary>
      <CharacterModalShellContent {...props} />
    </ApplauseCoreBoundary>
  );
}

function CharacterModalShellContent({
  character,
  version,
  linkableCharacters,
  loreEntriesForLinks = [],
  availableVersions,
  surface,
  routeAdapter: routeAdapterOverride,
}: CharacterModalShellProps) {
  useApplauseCharacterConsumer(character.id);
  const router = useRouter();
  const { state: modalInteraction } = useModalInteraction();
  const openingState = useRouteModalOpeningState();
  const [openingImage] = useState(() => openingState?.image);
  const routerRef = useRef(router);
  const focusScopeRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const mobileActionMenuRef = useRef<HTMLDivElement>(null);
  const statsTriggerRef = useRef<HTMLButtonElement>(null);
  const [animState, setAnimState] = useState<ModalAnimationState>('is-idle');
  const [dragX, setDragX] = useState(0);
  const [isDraggingCard, setIsDraggingCard] = useState(false);
  const gestureType = useRef<'none' | 'horizontal' | 'vertical'>('none');
  const isMobileViewport = useSyncExternalStore(
    subscribeToModalViewportChanges,
    isMobileModalViewport,
    getModalViewportServerSnapshot,
  );
  const { favoriteNames, toggleFavorite, portraitPreferences } = useUserPreferences();
  const favorite = favoriteNames.has(character.name);
  const shareLanding = modalInteraction.shareLanding;
  const shareLandingPortrait = normalizePortraitVariant(shareLanding?.portrait);
  const preferredPortraitVariant = resolvePreferredPortraitVariant(portraitPreferences, {
    female: hasFemalePortraitVariant(character),
    special: hasSpecialPortraitVariant(character),
  });
  const fallbackPortrait = shareLandingPortrait ?? preferredPortraitVariant;
  const fallbackPortraitShouldShare = Boolean(shareLandingPortrait) || preferredPortraitVariant !== 'male';
  const [portraitState, setPortraitState] = useState<PortraitRouteState>(() => (
    resolvePortraitRouteStateFromLocation({
      character,
      fallbackPortrait,
      fallbackShouldShare: fallbackPortraitShouldShare,
    })
  ));
  const [portraitIndex, setPortraitIndex] = useState(0);
  const portrait = characterPrimaryPortraitFor(character, portraitState.activeVariant, portraitIndex);
  const sharePortraitVariant = portraitState.explicitVariant;
  useEffect(() => {
    prefetchCharacterPortraitThumbnails(character.portraits, portrait?.url);
  }, [character.portraits, portrait?.url]);
  const characterRoutePath = useMemo(() => (
    characterPathWithPortrait(version, character.name, sharePortraitVariant)
  ), [character.name, sharePortraitVariant, version]);
  const characterWikiPath = useMemo<import('next').Route>(
    () => characterPath(version, character.name) as import('next').Route,
    [character.name, version],
  );
  const modalSurface = useMemo(() => resolveModalSurface(surface), [surface]);
  const loreLinks = useMemo(
    () => buildLoreTermLinks(version, loreEntriesForLinks),
    [loreEntriesForLinks, version],
  );
  const availableVersionSet = useMemo(() => (
    availableVersions ? new Set(availableVersions) : null
  ), [availableVersions]);
  const characterFrameStateKey = `${version}:${character.id}:${character.name}`;
  const [previousCharacterStateKey, setPreviousCharacterStateKey] = useState(characterFrameStateKey);
  const portraitSize = portrait
    ? { width: portrait.width, height: portrait.height }
    : undefined;
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isExpanding, setIsExpanding] = useState(false);
  const [isCollapsing, setIsCollapsing] = useState(false);
  const [selectedShareFragment, setSelectedShareFragment] = useState<string | null>(null);
  const [isShareDialogOpen, setIsShareDialogOpen] = useState(false);
  const [shareCloseSignal, setShareCloseSignal] = useState(0);
  const [isActionDrawerOpen, setIsActionDrawerOpen] = useState(false);
  const [isStatsOpen, setIsStatsOpen] = useState(false);
  const [sharedMessageDismissSignal, setSharedMessageDismissSignal] = useState(0);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isPreviewClosing, setIsPreviewClosing] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const { routeAdapter: surfaceRouteAdapter, policy: surfacePolicy } = modalSurface;
  const routeAdapter = routeAdapterOverride ?? surfaceRouteAdapter;
  const routeNavigationTimeoutRef = useRef<number | null>(null);
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);
  const expandTransitionTimeout = useRef<number | null>(null);
  const collapseTransitionTimeout = useRef<number | null>(null);
  const previewCloseTimeoutRef = useRef<number | null>(null);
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
  }, [router]);

  useEffect(() => {
    let cancelled = false;
    const nextState = resolvePortraitRouteStateFromLocation({
      character,
      fallbackPortrait,
      fallbackShouldShare: fallbackPortraitShouldShare,
    });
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

  if (characterFrameStateKey !== previousCharacterStateKey) {
    setPreviousCharacterStateKey(characterFrameStateKey);
    setPortraitIndex(0);
    setIsCollapsed(false);
    setIsExpanding(false);
    setIsCollapsing(false);
    setSelectedShareFragment(null);
    setIsShareDialogOpen(false);
    setShareCloseSignal((signal) => signal + 1);
    setIsActionDrawerOpen(false);
    setIsStatsOpen(false);
    setSharedMessageDismissSignal((signal) => signal + 1);
    setIsPreviewOpen(false);
    setIsPreviewClosing(false);
    setIsZoomed(false);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
    setAnimState('is-idle');
    setDragX(0);
    setIsDraggingCard(false);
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

  useEffect(() => {
    return () => {
      clearRouteNavigationTimeout();
      clearExpandTransition();
      clearCollapseTransition();
      if (previewCloseTimeoutRef.current != null) {
        window.clearTimeout(previewCloseTimeoutRef.current);
      }
    };
  }, [clearCollapseTransition, clearExpandTransition, clearRouteNavigationTimeout]);

  const resetRouteTransitionState = useCallback(() => {
    clearRouteNavigationTimeout();
    setAnimState('is-idle');
    setDragX(0);
    setIsDraggingCard(false);
    gestureType.current = 'none';
  }, [clearRouteNavigationTimeout]);

  const {
    resolveModalPath,
    modalNavigationDepth,
    isOpeningCancelled,
    clearShareLanding,
    prefetchLinkedModalRoute,
    pushLinkedModalRoute,
    replaceModalRoute,
    closeModal,
    goBackToPreviousModalTarget,
  } = useModalRouteSession({
    version,
    canonicalPath: characterRoutePath,
    routeAdapter,
    onBeforeClose: resetRouteTransitionState,
    onBeforeReplace: clearRouteNavigationTimeout,
  });

  const changePortraitVariant = useCallback((variant: PortraitVariant) => {
    setPortraitState({
      activeVariant: variant,
      explicitVariant: variant,
      currentUrlPortrait: variant,
      normalizedUrlPortrait: variant,
    });
    setPortraitIndex(0);
    replacePortraitSearchParam(variant);
  }, []);

  const changePortraitIndex = useCallback((index: number) => {
    setPortraitIndex(index);
  }, []);

  const replaceModalRouteAfterSwipe = useCallback((path: string, direction: 'next' | 'previous') => {
    if (animState !== 'is-idle') return;

    replaceModalRoute(path, {
      transition: (navigate) => {
        setAnimState(direction === 'next' ? 'is-exit-left-swipe' : 'is-exit-right-swipe');
        setDragX(direction === 'next' ? -window.innerWidth : window.innerWidth);
        routeNavigationTimeoutRef.current = window.setTimeout(() => {
          routeNavigationTimeoutRef.current = null;
          navigate();
        }, MODAL_ROUTE_SLIDE_TRANSITION_MS);
      },
    });
  }, [animState, replaceModalRoute]);

  const navigateToCharacter = useCallback((name: string) => {
    const target = canonicalCharacterForName(linkableCharacters, name);
    if (!target || target.name === character.name) return;
    clearShareLanding();
    pushLinkedModalRoute(characterPathWithPortrait(version, target.name, sharePortraitVariant));
  }, [character.name, clearShareLanding, linkableCharacters, pushLinkedModalRoute, sharePortraitVariant, version]);

  const navigateToLoreLink = useCallback((link: CatalogTermLink) => {
    clearShareLanding();
    pushLinkedModalRoute(link.href);
  }, [clearShareLanding, pushLinkedModalRoute]);

  const prefetchCharacterLink = useCallback((name: string) => {
    const target = canonicalCharacterForName(linkableCharacters, name);
    if (!target || target.name === character.name) return;
    prefetchLinkedModalRoute(characterPathWithPortrait(version, target.name, sharePortraitVariant));
  }, [character.name, linkableCharacters, prefetchLinkedModalRoute, sharePortraitVariant, version]);

  const prefetchLoreLink = useCallback((link: CatalogTermLink) => {
    prefetchLinkedModalRoute(link.href);
  }, [prefetchLinkedModalRoute]);

  const changeVersion = useCallback((nextVersion: VersionKey, characterName: string) => {
    if (nextVersion === version) return;
    if (availableVersionSet && !availableVersionSet.has(nextVersion)) return;
    clearShareLanding();
    replaceModalRoute(characterPathWithPortrait(nextVersion, characterName, sharePortraitVariant));
  }, [availableVersionSet, clearShareLanding, replaceModalRoute, sharePortraitVariant, version]);

  const {
    canNavigate: canNavigateCharacters,
    previousEntry: previousCharacter,
    nextEntry: nextCharacter,
  } = useMemo(() => resolveModalCharacterSequence({
    currentName: character.name,
    currentVersion: version,
    characterSequenceEntries: modalInteraction.characterSequenceEntries,
    modalNavigationDepth,
    supportsSequentialCharacterNavigation: surfacePolicy.supportsSequentialCharacterNavigation,
  }), [character.name, modalInteraction.characterSequenceEntries, modalNavigationDepth, surfacePolicy.supportsSequentialCharacterNavigation, version]);

  const prefetchAdjacentCharacter = useCallback((target: typeof previousCharacter) => {
    if (!surfacePolicy.prefetchAdjacentCharacterSequenceTargets) return;
    if (!canNavigateCharacters || !target) return;
    if (target.name === character.name && target.version === version) return;

    const targetPath = characterPathWithPortrait(target.version, target.name, sharePortraitVariant);
    const targetHref = routeAdapter
      ? routeAdapter.resolveHref(targetPath)
      : resolveModalPath(targetPath).href;
    prefetchFullModalRoute(routerRef.current, targetHref);
  }, [canNavigateCharacters, character.name, resolveModalPath, routeAdapter, sharePortraitVariant, surfacePolicy.prefetchAdjacentCharacterSequenceTargets, version]);

  const prefetchPreviousCharacter = useCallback(() => {
    prefetchAdjacentCharacter(previousCharacter);
  }, [prefetchAdjacentCharacter, previousCharacter]);

  const prefetchNextCharacter = useCallback(() => {
    prefetchAdjacentCharacter(nextCharacter);
  }, [nextCharacter, prefetchAdjacentCharacter]);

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

  useLayoutEffect(() => {
    if (!isMobileViewport) return undefined;
    const menu = mobileActionMenuRef.current;
    const dialog = dialogRef.current;
    const summary = summaryRef.current;
    if (!menu || !dialog || !summary) return undefined;

    const measure = () => {
      const header = summary.querySelector<HTMLElement>('.c-character-modal__header');
      const titleRow = summary.querySelector<HTMLElement>('.c-character-modal__title-row');
      const title = titleRow?.querySelector<HTMLElement>('h2');
      if (!header || !titleRow || !title) return;

      const rootRem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const headerStyle = getComputedStyle(header);
      const headerGap = Number.parseFloat(headerStyle.columnGap || headerStyle.gap) || rootRem * 0.5;
      const menuStyle = getComputedStyle(menu);
      const menuGap = Number.parseFloat(menuStyle.columnGap || menuStyle.gap) || rootRem * 0.375;
      // Prefer children widths so fallback (menu width:100%) does not lock stacking forever.
      const menuChildren = Array.from(menu.children) as HTMLElement[];
      const menuWidth = menuChildren.length
        ? menuChildren.reduce((sum, child, index) => {
            return sum + child.getBoundingClientRect().width + (index > 0 ? menuGap : 0);
          }, 0)
        : menu.getBoundingClientRect().width;
      if (menuWidth <= 0) return;

      const rowStyle = getComputedStyle(titleRow);
      const gap = Number.parseFloat(rowStyle.columnGap || rowStyle.gap) || rootRem * 0.5;
      const otherWidth = Array.from(titleRow.children)
        .filter((child) => child !== title)
        .reduce((sum, child) => sum + (child as HTMLElement).getBoundingClientRect().width, 0);
      const childGaps = Math.max(0, titleRow.children.length - 1) * gap;
      const minimumTitleWidth = Math.min(title.scrollWidth, rootRem * 6) + otherWidth + childGaps;
      // Menu is in-flow inside the header; stack when title track + actions no longer fit one row.
      const shouldStackHeader =
        menuWidth + headerGap + minimumTitleWidth > header.getBoundingClientRect().width;
      dialog.dataset.mobileActionFallback = shouldStackHeader ? 'true' : 'false';

      window.requestAnimationFrame(() => {
        const anchor = updateAnchorCache();
        const content = contentRef.current;
        if (!content || anchor <= 0) return;
        content.style.setProperty('--modal-summary-anchor', `${anchor}px`);
        if (isCollapsed) content.scrollTop = anchor;
      });
    };

    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(menu);
    observer?.observe(summary);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      delete dialog.dataset.mobileActionFallback;
    };
  }, [characterFrameStateKey, isCollapsed, isMobileViewport, updateAnchorCache]);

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

  const closePreview = useCallback(() => {
    if (!isPreviewOpenRef.current || previewCloseTimeoutRef.current != null) return;
    // Let the exit animation play before unmounting the overlay.
    setIsPreviewClosing(true);
    previewCloseTimeoutRef.current = window.setTimeout(() => {
      previewCloseTimeoutRef.current = null;
      setIsPreviewClosing(false);
      setIsPreviewOpen(false);
      setIsZoomed(false);
      setPan({ x: 0, y: 0 });
      setIsDragging(false);
    }, IMAGE_PREVIEW_EXIT_MS);
  }, [setIsDragging, setIsZoomed, setPan]);

  const closeIncompatibleOverlays = useCallback(() => {
    removeMountedTermPopovers(document);
    dismissSharedMessagePopover();
    setShareCloseSignal((signal) => signal + 1);
    setIsShareDialogOpen(false);
    closePreview();
  }, [closePreview, dismissSharedMessagePopover, setIsShareDialogOpen, setShareCloseSignal]);

  const prepareStatsOpen = useCallback(() => {
    closeIncompatibleOverlays();
    setIsActionDrawerOpen(false);
  }, [closeIncompatibleOverlays, setIsActionDrawerOpen]);

  const prepareShareOpen = useCallback(() => {
    setIsStatsOpen(false);
    setIsActionDrawerOpen(false);
    removeMountedTermPopovers(document);
    dismissSharedMessagePopover();
    closePreview();
  }, [closePreview, dismissSharedMessagePopover, setIsActionDrawerOpen, setIsStatsOpen]);

  const openImagePreview = useCallback(() => {
    setIsStatsOpen(false);
    setIsActionDrawerOpen(false);
    closeIncompatibleOverlays();
    // Reopen straight out of a pending exit: cancel the unmount and stay open.
    if (previewCloseTimeoutRef.current != null) {
      window.clearTimeout(previewCloseTimeoutRef.current);
      previewCloseTimeoutRef.current = null;
    }
    setIsPreviewClosing(false);
    setIsPreviewOpen(true);
  }, [closeIncompatibleOverlays, setIsActionDrawerOpen, setIsPreviewOpen, setIsStatsOpen]);

  useEffect(() => {
    const handleTermPopoverOpen = () => {
      setIsStatsOpen(false);
      setIsActionDrawerOpen(false);
      setShareCloseSignal((signal) => signal + 1);
      setIsShareDialogOpen(false);
      closePreview();
    };
    document.addEventListener(DAO_TERM_POPOVER_OPEN_EVENT, handleTermPopoverOpen);
    return () => document.removeEventListener(DAO_TERM_POPOVER_OPEN_EVENT, handleTermPopoverOpen);
  }, [closePreview, characterFrameStateKey]);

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

  const handleModalEscape = useCallback(() => {
    if (isPreviewOpenRef.current) {
      closePreview();
      return;
    }
    closeModal();
  }, [closeModal, closePreview]);

  const getPreviewFocusScope = useCallback(() => (
    isPreviewOpenRef.current ? previewRef.current : null
  ), []);

  useModalFocusContainment({
    scopeRef: focusScopeRef,
    dialogRef,
    initialFocusRef: closeButtonRef,
    enabled: !isOpeningCancelled,
    onEscape: handleModalEscape,
    getScopeOverride: getPreviewFocusScope,
  });

  const desktopNavigationHidden = isMobileViewport;
  const shareFragment = selectedShareFragment?.trim();
  const isFragmentShare = Boolean(shareFragment);
  const mediaAspect = getInitialModalMediaAspect(portraitSize);
  const imageAspect = getInitialModalImageAspect(portraitSize);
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
    animState !== 'is-resetting'
      && animState !== 'is-exit-left-swipe'
      && animState !== 'is-exit-right-swipe'
      && animState,
  ].filter(Boolean).join(' ');
  const mobileActionMenu = isMobileViewport ? (
    <div ref={mobileActionMenuRef} className="c-character-modal__mobile-action-menu">
      {surfacePolicy.showWikiLink ? <EmbedWikiLink href={characterWikiPath} /> : null}
      <ActionDrawer
        key={characterFrameStateKey}
        id="c-character-modal__action-drawer"
        className="c-character-modal__mobile-action-drawer"
        drawerClassName="c-character-modal__action-drawer"
        triggerClassName="c-icon-button c-character-modal__control-btn c-character-modal__action-drawer-trigger"
        triggerLabel="更多操作"
        closeLabel="关闭操作菜单"
        triggerIcon={<EllipsisVertical className="size-5" />}
        closeIcon={<X className="size-5" />}
        open={isActionDrawerOpen}
        onOpenChange={(open) => {
          if (open) {
            setIsStatsOpen(false);
            closeIncompatibleOverlays();
          }
          setIsActionDrawerOpen(open);
        }}
      >
        {({ closeDrawer }) => (
          <>
            <ShareButton
              characterName={character.name}
              fragment={shareFragment}
              version={version}
              portrait={sharePortraitVariant}
              triggerLabel={isFragmentShare ? '分享选中设定片段' : '分享'}
              triggerClassName={`c-icon-button c-character-modal__control-btn${isFragmentShare ? ' is-share-fragment-active' : ''}`}
              dialogTitle={isFragmentShare ? `分享 ${character.name} 的设定片段` : undefined}
              preserveSelection={isFragmentShare}
              closeSignal={shareCloseSignal}
              onOpenChange={(open) => {
                setIsShareDialogOpen(open);
                if (open) {
                  prepareShareOpen();
                  closeDrawer();
                }
              }}
            />
            <FavoriteButton
              characterName={character.name}
              favorite={favorite}
              onToggleFavorite={toggleFavorite}
              className="c-character-modal__control-btn"
            />
          </>
        )}
      </ActionDrawer>
    </div>
  ) : null;

  if (isOpeningCancelled) return null;

  return (
    <ModalBackdrop onDismiss={closeModal}>
      <div ref={focusScopeRef} className="l-modal-wrapper">
        <section
          ref={dialogRef}
          className={modalClassName}
          style={{ ...mediaStyle, ...fgStyle }}
          role="dialog"
          aria-modal="true"
          aria-label={character.name}
          tabIndex={0}
        >
          <div className="c-character-modal__absolute-controls">
            {surfacePolicy.showWikiLink ? (
              <span className="c-desktop-only" aria-hidden={isMobileViewport} inert={isMobileViewport ? true : undefined}>
                <EmbedWikiLink href={characterWikiPath} />
              </span>
            ) : null}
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
                closeSignal={shareCloseSignal}
                onOpenChange={(open) => {
                  setIsShareDialogOpen(open);
                  if (open) prepareShareOpen();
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
              aria-label="返回上一项"
              onClick={goBackToPreviousModalTarget}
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
            onIntentPrefetchCharacter={prefetchCharacterLink}
            onIntentPrefetchLoreLink={prefetchLoreLink}
            loreLinks={loreLinks}
            shareLanding={shareLanding}
            onFragmentSelectionChange={setSelectedShareFragment}
            isFragmentShareOpen={isShareDialogOpen}
            sharedMessageDismissSignal={sharedMessageDismissSignal}
            showDesktopActions={false}
            mediaStyle={mediaStyle}
            openingImage={openingImage}
            imagePreviewButtonRef={previewTriggerRef}
            onOpenImagePreview={openImagePreview}
            contentRef={contentRef}
            contentClassName={(isCollapsing || isExpanding) ? 'is-transitioning' : undefined}
            onContentScroll={handleMobileScroll}
            summaryRef={summaryRef}
            mobileActionMenu={mobileActionMenu}
            mediaAction={(
              <CharacterApplausePill
                character={character}
                variant="modal"
                triggerRef={statsTriggerRef}
                open={isStatsOpen}
                onOpenChange={setIsStatsOpen}
                onBeforeOpen={prepareStatsOpen}
              />
            )}
            isMobileViewport={isMobileViewport}
            activePortraitVariant={portraitState.activeVariant}
            sharePortraitVariant={sharePortraitVariant}
            onPortraitVariantChange={changePortraitVariant}
            activePortraitIndex={portraitIndex}
            onPortraitIndexChange={changePortraitIndex}
          />
        </section>
        {surfacePolicy.supportsSequentialCharacterNavigation ? (
          <>
            <button
              type="button"
              className="c-modal-wrapper__desktop-nav-btn c-modal-wrapper__desktop-nav-btn--prev"
              onClick={navigateToPreviousCharacter}
              onFocus={prefetchPreviousCharacter}
              onMouseEnter={prefetchPreviousCharacter}
              onTouchStart={prefetchPreviousCharacter}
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
              onFocus={prefetchNextCharacter}
              onMouseEnter={prefetchNextCharacter}
              onTouchStart={prefetchNextCharacter}
              disabled={!canNavigateCharacters}
              aria-label="下一个角色"
              aria-hidden={desktopNavigationHidden}
              tabIndex={desktopNavigationHidden ? -1 : 0}
            >
              <ChevronRight aria-hidden="true" className="w-6 h-6" />
            </button>
          </>
        ) : null}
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
      {isPreviewOpen && portrait ? (
        <div
          ref={previewRef}
          className={isPreviewClosing ? 'c-image-preview-overlay is-closing' : 'c-image-preview-overlay'}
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
            <ProgressiveImage
              key={portrait.url}
              source={portrait}
              alt={character.name}
              className={`c-image-preview-overlay__img ${isZoomed ? 'is-zoomed' : ''} ${isDragging ? 'is-dragging' : ''}`}
              fallback={(
                <TextAvatar
                  alt={character.name}
                  text={character.name.slice(0, 2)}
                  className="c-image-preview-overlay__img c-text-avatar--large"
                />
              )}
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
    </ModalBackdrop>
  );
}
