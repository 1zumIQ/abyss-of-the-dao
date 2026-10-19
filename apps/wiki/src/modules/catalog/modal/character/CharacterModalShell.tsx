'use client';
import { messages } from '../messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { Button } from '@daoyuan/ui/button';
import { type CSSProperties, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
  type PortraitAsset,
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
import { CharacterDetailContent } from './CharacterDetailContent';
import { EmbedWikiLink } from '../ui/EmbedWikiLink';
import { FavoriteButton } from '@/modules/catalog/preferences/ui/FavoriteButton';
import {
  useModalInteraction,
  useRouteModalOpeningState,
} from '@/modules/catalog/modal/client';
import { ModalVersionSelect } from './ModalVersionSelect';
import { ShareButton } from '@/modules/catalog/sharing/ui';
import { useUserPreferences } from '@/modules/catalog/preferences/client';
import {
  excludedImageThemesFor,
  resolvePreferredPortraitVariant,
} from '@/modules/catalog/preferences/domain';
import { useModalRouteSession } from '@/modules/catalog/modal/client';
import { getModalMediaStyle } from '@daoyuan/catalog/modal/layout';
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
import {
  MODAL_FRAME_ACTION_CLASS_NAME,
  ModalFrame,
} from '@daoyuan/catalog/modal/frame';
import { isModalMediaTouchGestureClaimed } from '@daoyuan/catalog/modal/media';
import { useModalVerticalCover } from '@daoyuan/catalog/modal/vertical-cover';

const MODAL_ROUTE_SLIDE_TRANSITION_MS = 240;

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

export { cleanModalRoutePath };

export function MissingCharacterModalShell({
  name,
  version,
  availableVersions,
  surface,
  routeAdapter: routeAdapterOverride,
}: MissingCharacterModalShellProps) {
  const t = useTranslations(messages);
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

  if (isOpeningCancelled) return null;

  return (
    <ModalFrame
      ariaLabel={name}
      onRequestClose={closeModal}
      dialogClassName="c-character-modal c-modal-portrait c-character-modal--state c-character-modal--fg c-character-modal--route"
      controlsClassName="c-character-modal__absolute-controls"
      closeButtonClassName="c-icon-button c-character-modal__control-btn c-character-modal__close-btn"
      closeIcon={<X aria-hidden="true" className="size-5" />}
      beforeContent={modalNavigationDepth > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-icon-button c-character-modal__control-btn c-character-modal__back-btn`}
              aria-label={t('returnToPreviousItem')}
              onClick={goBackToPreviousModalTarget}
            >
              <ArrowLeft aria-hidden="true" className="size-5" />
            </Button>
      ) : null}
    >
      <div className="c-character-modal__content c-modal-portrait__content c-character-modal__content--state c-scroll-region">
            <section className="c-character-modal__state" role="status" data-tone="muted">
              <div className="c-character-modal__title-row">
                <h2>{name}</h2>
                <ModalVersionSelect
                  version={version}
                  availableVersions={availableVersions}
                  onVersionChange={changeVersion}
                />
              </div>
              <p>{t('missingCharacterLore', { name, version: VERSION_LABELS[version] })}</p>
            </section>
      </div>
    </ModalFrame>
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
  const t = useTranslations(messages);
  const previousNavigationId = useId();
  const nextNavigationId = useId();
  const scrollCueId = useId();
  useApplauseCharacterConsumer(character.id);
  const router = useRouter();
  const { state: modalInteraction } = useModalInteraction();
  const openingState = useRouteModalOpeningState();
  const [openingImage] = useState(() => openingState?.image);
  const routerRef = useRef(router);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const mobileActionMenuRef = useRef<HTMLDivElement>(null);
  const statsTriggerRef = useRef<HTMLButtonElement>(null);
  const [animState, setAnimState] = useState<ModalAnimationState>('is-idle');
  const [dragX, setDragX] = useState(0);
  const [isDraggingCard, setIsDraggingCard] = useState(false);
  const gestureType = useRef<'none' | 'horizontal' | 'vertical'>('none');
  const { favoriteNames, toggleFavorite, portraitPreferences, imagePreferences } = useUserPreferences();
  const favorite = favoriteNames.has(character.name);
  const shareLanding = modalInteraction.shareLanding;
  const shareLandingPortrait = normalizePortraitVariant(shareLanding?.portrait);
  const preferredPortraitVariant = resolvePreferredPortraitVariant(portraitPreferences, {
    female: hasFemalePortraitVariant(character),
    special: hasSpecialPortraitVariant(character),
  });
  const fallbackPortrait = shareLandingPortrait ?? preferredPortraitVariant;
  const fallbackPortraitShouldShare = Boolean(shareLandingPortrait) || preferredPortraitVariant !== 'male';
  const excludedPortraitThemes = useMemo(
    () => excludedImageThemesFor(imagePreferences),
    [imagePreferences],
  );
  const [portraitState, setPortraitState] = useState<PortraitRouteState>(() => (
    resolvePortraitRouteStateFromLocation({
      character,
      fallbackPortrait,
      fallbackShouldShare: fallbackPortraitShouldShare,
    })
  ));
  const portrait = characterPrimaryPortraitFor(
    character,
    portraitState.activeVariant,
    0,
    { excludedThemes: excludedPortraitThemes },
  );
  const sharePortraitVariant = portraitState.explicitVariant;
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
  const [selectedShareFragment, setSelectedShareFragment] = useState<string | null>(null);
  const [isShareDialogOpen, setIsShareDialogOpen] = useState(false);
  const [shareCloseSignal, setShareCloseSignal] = useState(0);
  const [isActionDrawerOpen, setIsActionDrawerOpen] = useState(false);
  const [isStatsOpen, setIsStatsOpen] = useState(false);
  const [sharedMessageDismissSignal, setSharedMessageDismissSignal] = useState(0);
  const [mediaPreviewCloseSignal, setMediaPreviewCloseSignal] = useState(0);
  const { routeAdapter: surfaceRouteAdapter, policy: surfacePolicy } = modalSurface;
  const routeAdapter = routeAdapterOverride ?? surfaceRouteAdapter;
  const routeNavigationTimeoutRef = useRef<number | null>(null);
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);
  const dismissSharedMessagePopover = useCallback(() => {
    setSharedMessageDismissSignal((signal) => signal + 1);
  }, []);
  const {
    dialogRef,
    contentRef,
    summaryRef,
    bodyRef,
    cueRef,
    isMobileViewport,
    isCollapsed,
    isCollapsing,
    isExpanding,
    isBodyHidden,
    collapse: collapseToDetailsAnchor,
    requestLayoutSync,
  } = useModalVerticalCover({
    enabled: true,
    resetKey: characterFrameStateKey,
    onModeChange: dismissSharedMessagePopover,
  });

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
    setSelectedShareFragment(null);
    setIsShareDialogOpen(false);
    setShareCloseSignal((signal) => signal + 1);
    setIsActionDrawerOpen(false);
    setIsStatsOpen(false);
    setSharedMessageDismissSignal((signal) => signal + 1);
    setMediaPreviewCloseSignal((signal) => signal + 1);
    setAnimState('is-idle');
    setDragX(0);
    setIsDraggingCard(false);
  }

  useEffect(() => {
    gestureType.current = 'none';
  }, [characterFrameStateKey]);

  const clearRouteNavigationTimeout = useCallback(() => {
    if (routeNavigationTimeoutRef.current == null) return;
    window.clearTimeout(routeNavigationTimeoutRef.current);
    routeNavigationTimeoutRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      clearRouteNavigationTimeout();
    };
  }, [clearRouteNavigationTimeout]);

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
    replacePortraitSearchParam(variant);
  }, []);

  const changeActivePortrait = useCallback((nextPortrait: PortraitAsset) => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const style = getModalMediaStyle(nextPortrait);
    dialog.style.setProperty('--modal-media-aspect', style['--modal-media-aspect']);
    dialog.style.setProperty('--modal-image-aspect', style['--modal-image-aspect']);
    dialog.style.setProperty(
      '--modal-image-height-ratio',
      style['--modal-image-height-ratio'],
    );
    requestLayoutSync();
  }, [dialogRef, requestLayoutSync]);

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
    const targetHref = resolveModalPath(targetPath).href;
    prefetchFullModalRoute(routerRef.current, targetHref);
  }, [canNavigateCharacters, character.name, resolveModalPath, sharePortraitVariant, surfacePolicy.prefetchAdjacentCharacterSequenceTargets, version]);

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
        requestLayoutSync();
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
  }, [characterFrameStateKey, dialogRef, isMobileViewport, requestLayoutSync, summaryRef]);

  const handleMobileTouchStart = useCallback((event: TouchEvent) => {
    if (!isMobileViewport) return;
    const touch = event.touches[0];
    if (!touch) return;
    touchStartX.current = touch.clientX;
    touchStartY.current = touch.clientY;
    gestureType.current = 'none';
    setIsDraggingCard(false);
  }, [isMobileViewport]);

  const handleMobileTouchMove = useCallback((event: TouchEvent) => {
    if (!isMobileViewport) return;
    if (isModalMediaTouchGestureClaimed(event)) {
      gestureType.current = 'none';
      setIsDraggingCard(false);
      setDragX(0);
      return;
    }
    if (isCollapsing || isExpanding) {
      gestureType.current = 'none';
      setIsDraggingCard(false);
      setDragX(0);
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

    if (gestureType.current !== 'horizontal' || !canNavigateCharacters) return;
    setDragX(diffX);
    if (event.cancelable) event.preventDefault();
  }, [canNavigateCharacters, isCollapsing, isExpanding, isMobileViewport]);

  const handleMobileTouchEnd = useCallback((event: TouchEvent) => {
    if (isModalMediaTouchGestureClaimed(event)) {
      setIsDraggingCard(false);
      gestureType.current = 'none';
      setDragX(0);
      return;
    }
    const wasHorizontal = gestureType.current === 'horizontal';
    setIsDraggingCard(false);
    gestureType.current = 'none';

    if (!isMobileViewport || isCollapsing || isExpanding) {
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
  }, [canNavigateCharacters, dragX, isCollapsing, isExpanding, isMobileViewport, swipeToNextCharacter, swipeToPreviousCharacter]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    dialog.addEventListener('touchstart', handleMobileTouchStart, { passive: false });
    dialog.addEventListener('touchmove', handleMobileTouchMove, { passive: false });
    dialog.addEventListener('touchend', handleMobileTouchEnd, { passive: false });

    return () => {
      dialog.removeEventListener('touchstart', handleMobileTouchStart);
      dialog.removeEventListener('touchmove', handleMobileTouchMove);
      dialog.removeEventListener('touchend', handleMobileTouchEnd);
    };
  }, [dialogRef, handleMobileTouchEnd, handleMobileTouchMove, handleMobileTouchStart]);

  const closeIncompatibleOverlays = useCallback(() => {
    removeMountedTermPopovers(document);
    dismissSharedMessagePopover();
    setShareCloseSignal((signal) => signal + 1);
    setIsShareDialogOpen(false);
    setMediaPreviewCloseSignal((signal) => signal + 1);
  }, [dismissSharedMessagePopover, setIsShareDialogOpen, setShareCloseSignal]);

  const prepareStatsOpen = useCallback(() => {
    closeIncompatibleOverlays();
    setIsActionDrawerOpen(false);
  }, [closeIncompatibleOverlays, setIsActionDrawerOpen]);

  const prepareShareOpen = useCallback(() => {
    setIsStatsOpen(false);
    setIsActionDrawerOpen(false);
    removeMountedTermPopovers(document);
    dismissSharedMessagePopover();
    setMediaPreviewCloseSignal((signal) => signal + 1);
  }, [dismissSharedMessagePopover, setIsActionDrawerOpen, setIsStatsOpen]);

  useEffect(() => {
    const handleTermPopoverOpen = () => {
      setIsStatsOpen(false);
      setIsActionDrawerOpen(false);
      setShareCloseSignal((signal) => signal + 1);
      setIsShareDialogOpen(false);
      setMediaPreviewCloseSignal((signal) => signal + 1);
    };
    document.addEventListener(DAO_TERM_POPOVER_OPEN_EVENT, handleTermPopoverOpen);
    return () => document.removeEventListener(DAO_TERM_POPOVER_OPEN_EVENT, handleTermPopoverOpen);
  }, [characterFrameStateKey]);

  const desktopNavigationHidden = isMobileViewport;
  const shareFragment = selectedShareFragment?.trim();
  const isFragmentShare = Boolean(shareFragment);
  const mediaStyle = getModalMediaStyle(portrait);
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
    'c-modal-portrait',
    'c-modal-cover',
    'c-character-modal--fg',
    'c-character-modal--route',
    isCollapsed && 'is-collapsed',
    (isCollapsing || isExpanding) && 'is-media-resizing',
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
        triggerClassName={`${MODAL_FRAME_ACTION_CLASS_NAME} c-icon-button c-character-modal__control-btn c-character-modal__action-drawer-trigger`}
        triggerLabel={t('moreActions')}
        closeLabel={t('closeActionMenu')}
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
              triggerLabel={isFragmentShare ? t('shareSelectedLore') : t('share')}
              triggerClassName={`c-icon-button c-character-modal__control-btn${isFragmentShare ? ' is-share-fragment-active' : ''}`}
              dialogTitle={isFragmentShare ? t('shareCharacterLore', { p0: character.name }) : undefined}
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

  const dialogAriaOwns = [
    !isMobileViewport && surfacePolicy.supportsSequentialCharacterNavigation
      ? previousNavigationId
      : null,
    !isMobileViewport && surfacePolicy.supportsSequentialCharacterNavigation
      ? nextNavigationId
      : null,
    isMobileViewport && !isCollapsed ? scrollCueId : null,
  ].filter((id): id is string => id !== null).join(' ') || undefined;

  return (
    <ModalFrame
      ariaLabel={character.name}
      onRequestClose={closeModal}
      dialogRef={dialogRef}
      closeButtonRef={closeButtonRef}
      dialogClassName={modalClassName}
      dialogStyle={{ ...mediaStyle, ...fgStyle }}
      dialogAriaOwns={dialogAriaOwns}
      controlsClassName="c-character-modal__absolute-controls"
      closeButtonClassName="c-icon-button c-character-modal__control-btn c-character-modal__close-btn"
      closeIcon={<X aria-hidden="true" className="size-5" />}
      controls={(
        <>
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
              triggerLabel={isFragmentShare ? t('shareSelectedLore') : t('share')}
              triggerClassName={`${MODAL_FRAME_ACTION_CLASS_NAME} c-icon-button c-character-modal__control-btn${isFragmentShare ? ' is-share-fragment-active' : ''}`}
              dialogTitle={isFragmentShare ? t('shareCharacterLore', { p0: character.name }) : undefined}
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
              className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-character-modal__control-btn`}
            />
          </span>
        </>
      )}
      beforeContent={modalNavigationDepth > 0 ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-icon-button c-character-modal__control-btn c-character-modal__back-btn`}
          aria-label={t('returnToPreviousItem')}
          onClick={goBackToPreviousModalTarget}
        >
          <ArrowLeft aria-hidden="true" className="size-5" />
        </Button>
      ) : null}
      outsideDialog={(
        <>
          {surfacePolicy.supportsSequentialCharacterNavigation ? (
            <>
              <button
                id={previousNavigationId}
                type="button"
                className="c-modal-wrapper__desktop-nav-btn c-modal-wrapper__desktop-nav-btn--prev"
                onClick={navigateToPreviousCharacter}
                onFocus={prefetchPreviousCharacter}
                onMouseEnter={prefetchPreviousCharacter}
                onTouchStart={prefetchPreviousCharacter}
                disabled={!canNavigateCharacters}
                aria-label={t('previousCharacterButton')}
                aria-hidden={desktopNavigationHidden}
                tabIndex={desktopNavigationHidden ? -1 : 0}
              >
                <ChevronLeft aria-hidden="true" className="w-6 h-6" />
              </button>
              <button
                id={nextNavigationId}
                type="button"
                className="c-modal-wrapper__desktop-nav-btn c-modal-wrapper__desktop-nav-btn--next"
                onClick={navigateToNextCharacter}
                onFocus={prefetchNextCharacter}
                onMouseEnter={prefetchNextCharacter}
                onTouchStart={prefetchNextCharacter}
                disabled={!canNavigateCharacters}
                aria-label={t('nextCharacterButton')}
                aria-hidden={desktopNavigationHidden}
                tabIndex={desktopNavigationHidden ? -1 : 0}
              >
                <ChevronRight aria-hidden="true" className="w-6 h-6" />
              </button>
            </>
          ) : null}
          {isMobileViewport && !isCollapsed ? (
            <button
              id={scrollCueId}
              ref={cueRef}
              type="button"
              className="c-character-modal__mobile-scroll-arrow-container c-modal-cover__scroll-cue"
              aria-label={t('expandDetails')}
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
        </>
      )}
    >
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
            openingImage={openingImage}
            mediaPreviewCloseSignal={mediaPreviewCloseSignal}
            contentRef={contentRef}
            contentClassName={(isCollapsing || isExpanding) ? 'is-transitioning' : undefined}
            summaryRef={summaryRef}
            bodyRef={bodyRef}
            isBodyHidden={isBodyHidden}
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
            excludedPortraitThemes={excludedPortraitThemes}
            activePortraitVariant={portraitState.activeVariant}
            sharePortraitVariant={sharePortraitVariant}
            onPortraitVariantChange={changePortraitVariant}
            onActivePortraitChange={changeActivePortrait}
          />
    </ModalFrame>
  );
}
