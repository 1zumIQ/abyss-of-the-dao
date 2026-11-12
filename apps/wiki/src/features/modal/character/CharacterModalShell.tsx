'use client';
import { messages } from "../messages";
import { useTranslations } from '@daoyuan/i18n/react';

import { Button } from '@daoyuan/ui/button';
import { type CSSProperties, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, ChevronUp, EllipsisVertical, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { ActionDrawer } from './ActionDrawer';
import {
  VERSION_LABELS,
  type VersionKey,
} from '@daoyuan/content/versioning';
import {
  normalizePortraitVariant,
  type CharacterRecord,
  type PortraitAsset,
  type PortraitVariant,
} from '@daoyuan/content/character/domain';
import {
  characterPath,
  characterPathWithPortrait,
  replacePortraitSearchParam,
  resolvePortraitRouteStateFromLocation,
  withPortraitSearchParam,
  type PortraitRouteState,
} from '@daoyuan/content/character/routes';
import { CharacterApplausePill } from '@daoyuan/applause/ui';
import { CharacterDetailContent } from "./CharacterDetailContent";
import {
  characterEntryCloseTarget,
  characterEntryPath,
  characterEntryPortrait,
  characterEntryPortraitVariants,
  characterEntrySequenceEntry,
  characterEntryTermLinks,
  characterEntryView,
  type CharacterEntry,
} from './character-entry';
import { EmbedWikiLink } from '../EmbedWikiLink';
import { FavoriteButton } from '@/features/preferences/FavoriteButton';
import { useModalInteractionSelector, type ModalInteractionState } from '@/features/modal/navigation/ModalInteractionProvider';
import { useRouteModalOpeningState } from '@/features/modal/navigation/RouteModalCoordinator';
import { useModalRouteSession } from '@/features/modal/navigation/useModalRouteSession';
import { prefetchFullModalRoute } from '@/features/modal/navigation/prefetch';
import { WorkshopInfoButton } from '@/shared/workshop/WorkshopInfoButton';
import { useWorkshopEntryRelease, type WorkshopReleaseChoice } from '@/shared/workshop/useWorkshopEntryRelease';
import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';
import { ModalVersionSelect } from "./ModalVersionSelect";
import { ShareButton } from '@daoyuan/sharing/ui';
import { useUserPreferences } from '@/features/preferences/UserPreferencesProvider';
import { excludedImageThemesFor, resolvePreferredPortraitVariant } from '@/features/preferences/preferences';
import { getModalMediaStyle } from '@daoyuan/modal/layout';
import type { CatalogTermLink, LoreTermLinkSource } from '@daoyuan/content/terms/domain';
import {
  DAO_TERM_POPOVER_OPEN_EVENT,
  removeMountedTermPopovers,
} from '@daoyuan/content/terms/popover';
import {
  modalCharacterSequencePath,
  resolveModalCharacterSequence,
} from '@/features/modal/navigation/character-sequence';
import type { ModalSurfaceRouteAdapter } from '@/features/modal/navigation/route-types';
import { resolveModalSurface, type ModalSurfaceName } from '../modal-surface';
import { useApplauseCharacterConsumer } from '@daoyuan/applause/client/provider';
import { ApplauseCoreBoundary } from '@daoyuan/applause/client/core-boundary';
import {
  MODAL_FRAME_ACTION_CLASS_NAME,
  ModalFrame,
} from '@daoyuan/modal/frame';
import { isModalMediaTouchGestureClaimed } from '@daoyuan/modal/media';
import { useModalVerticalCover } from '@daoyuan/modal/vertical-cover';

const MODAL_ROUTE_SLIDE_TRANSITION_MS = 240;

type LinkableCharacter = Pick<CharacterRecord, 'name' | 'aliases'>;

const EMPTY_LINKABLE_CHARACTERS: readonly LinkableCharacter[] = [];
const EMPTY_LORE_ENTRIES: readonly LoreTermLinkSource[] = [];
/** A Workshop character shows its images in one group and names no portrait in its URL. */
const DEFAULT_PORTRAIT_ROUTE_STATE: PortraitRouteState = { activeVariant: 'male' };
const selectShareLanding = (state: ModalInteractionState) => state.shareLanding;
const selectCharacterSequenceEntries = (state: ModalInteractionState) => state.characterSequenceEntries;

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
  entry: CharacterEntry;
  /** A builtin character's version: the characters and Lore its body links, and the versions that have it. */
  linkableCharacters?: readonly LinkableCharacter[];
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

    replaceModalRoute(characterPath(nextVersion, name));
  }, [availableVersionSet, name, replaceModalRoute, version]);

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
    <ApplauseCoreBoundary enabled={props.entry.kind === 'builtin'}>
      {props.entry.kind === 'workshop'
        ? <WorkshopCharacterModalShell {...props} workshop={props.entry.workshop} />
        : <CharacterModalShellContent {...props} />}
    </ApplauseCoreBoundary>
  );
}

/** The shell over the release of a Workshop character that its release switch shows. */
function WorkshopCharacterModalShell({
  workshop,
  ...props
}: CharacterModalShellProps & { workshop: WorkshopEntryView<'character'> }) {
  const { view, release } = useWorkshopEntryRelease(workshop);
  const entry = useMemo<CharacterEntry>(() => ({ kind: 'workshop', workshop: view }), [view]);
  return <CharacterModalShellContent {...props} entry={entry} workshopRelease={release} />;
}

function CharacterModalShellContent({
  entry,
  linkableCharacters = EMPTY_LINKABLE_CHARACTERS,
  loreEntriesForLinks = EMPTY_LORE_ENTRIES,
  availableVersions,
  surface,
  routeAdapter: routeAdapterOverride,
  workshopRelease,
}: CharacterModalShellProps & {
  /** The release switch of a Workshop character. */
  workshopRelease?: WorkshopReleaseChoice | null;
}) {
  const t = useTranslations(messages);
  const previousNavigationId = useId();
  const nextNavigationId = useId();
  const scrollCueId = useId();
  const view = useMemo(() => characterEntryView(entry), [entry]);
  // A game version's character: applause, share links and portrait variants
  // follow it.
  const character = entry.kind === 'builtin' ? entry.character : undefined;
  const version = entry.kind === 'builtin' ? entry.version : null;
  useApplauseCharacterConsumer(character?.id ?? 0, character !== undefined);
  const router = useRouter();
  const shareLanding = useModalInteractionSelector(selectShareLanding);
  const characterSequenceEntries = useModalInteractionSelector(selectCharacterSequenceEntries);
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
  const { favoriteIds, toggleFavorite, portraitPreferences, imagePreferences } = useUserPreferences();
  const favoriteId = view.entryId;
  const favorite = favoriteIds.has(favoriteId);
  const shareLandingPortrait = normalizePortraitVariant(shareLanding?.portrait);
  const preferredPortraitVariant = resolvePreferredPortraitVariant(
    portraitPreferences,
    characterEntryPortraitVariants(entry),
  );
  const fallbackPortrait = shareLandingPortrait ?? preferredPortraitVariant;
  const fallbackPortraitShouldShare = Boolean(shareLandingPortrait) || preferredPortraitVariant !== 'male';
  const excludedPortraitThemes = useMemo(
    () => excludedImageThemesFor(imagePreferences),
    [imagePreferences],
  );
  const [portraitState, setPortraitState] = useState<PortraitRouteState>(() => (
    character
      ? resolvePortraitRouteStateFromLocation({
        character,
        fallbackPortrait,
        fallbackShouldShare: fallbackPortraitShouldShare,
      })
      : DEFAULT_PORTRAIT_ROUTE_STATE
  ));
  const portrait = characterEntryPortrait(entry, portraitState.activeVariant, excludedPortraitThemes);
  const sharePortraitVariant = portraitState.explicitVariant;
  const characterRoutePath = useMemo(
    () => characterEntryPath(entry, sharePortraitVariant),
    [entry, sharePortraitVariant],
  );
  const characterWikiPath = useMemo(() => characterEntryPath(entry), [entry]);
  const modalSurface = useMemo(() => resolveModalSurface(surface), [surface]);
  const termLinks = useMemo(
    () => characterEntryTermLinks(entry, { characters: linkableCharacters, lore: loreEntriesForLinks }),
    [entry, linkableCharacters, loreEntriesForLinks],
  );
  const availableVersionSet = useMemo(() => (
    availableVersions ? new Set(availableVersions) : null
  ), [availableVersions]);
  const characterFrameStateKey = `${view.stateKey}:${view.name}`;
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
    if (!character) return undefined;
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
    prefetchLinkedModalRoute,
    pushLinkedModalRoute,
    replaceModalRoute,
    closeModal,
    goBackToPreviousModalTarget,
  } = useModalRouteSession({
    ...characterEntryCloseTarget(entry),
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

  // A linked character opens in the portrait variant the reader chose here.
  const navigateToCharacterLink = useCallback((link: CatalogTermLink) => {
    if (link.href === characterWikiPath) return;
    pushLinkedModalRoute(withPortraitSearchParam(link.href, sharePortraitVariant));
  }, [characterWikiPath, pushLinkedModalRoute, sharePortraitVariant]);

  const navigateToLoreLink = useCallback((link: CatalogTermLink) => {
    pushLinkedModalRoute(link.href);
  }, [pushLinkedModalRoute]);

  const prefetchCharacterLink = useCallback((link: CatalogTermLink) => {
    if (link.href === characterWikiPath) return;
    prefetchLinkedModalRoute(withPortraitSearchParam(link.href, sharePortraitVariant));
  }, [characterWikiPath, prefetchLinkedModalRoute, sharePortraitVariant]);

  const prefetchLoreLink = useCallback((link: CatalogTermLink) => {
    prefetchLinkedModalRoute(link.href);
  }, [prefetchLinkedModalRoute]);

  // A game version's character opens in the chosen version. A Workshop
  // character is in no version: its switch is between its package's releases.
  const changeVersion = useCallback((nextVersion: VersionKey, characterName: string) => {
    if (version === null || nextVersion === version) return;
    if (availableVersionSet && !availableVersionSet.has(nextVersion)) return;
    replaceModalRoute(characterPathWithPortrait(nextVersion, characterName, sharePortraitVariant));
  }, [availableVersionSet, replaceModalRoute, sharePortraitVariant, version]);

  const showsCharacterSequence = surfacePolicy.supportsSequentialCharacterNavigation;
  const currentSequenceEntry = useMemo(() => characterEntrySequenceEntry(entry), [entry]);
  const {
    canNavigate: canNavigateCharacters,
    previousEntry: previousCharacter,
    nextEntry: nextCharacter,
  } = useMemo(() => resolveModalCharacterSequence({
    current: currentSequenceEntry,
    characterSequenceEntries: characterSequenceEntries,
    modalNavigationDepth,
    supportsSequentialCharacterNavigation: surfacePolicy.supportsSequentialCharacterNavigation,
  }), [currentSequenceEntry, characterSequenceEntries, modalNavigationDepth, surfacePolicy.supportsSequentialCharacterNavigation]);

  const prefetchAdjacentCharacter = useCallback((target: typeof previousCharacter) => {
    if (!surfacePolicy.prefetchAdjacentCharacterSequenceTargets) return;
    if (!canNavigateCharacters || !target) return;
    const targetPath = modalCharacterSequencePath(target, sharePortraitVariant);
    if (targetPath === characterRoutePath) return;

    const targetHref = resolveModalPath(targetPath).href;
    prefetchFullModalRoute(routerRef.current, targetHref);
  }, [canNavigateCharacters, characterRoutePath, resolveModalPath, sharePortraitVariant, surfacePolicy.prefetchAdjacentCharacterSequenceTargets]);

  const prefetchPreviousCharacter = useCallback(() => {
    prefetchAdjacentCharacter(previousCharacter);
  }, [prefetchAdjacentCharacter, previousCharacter]);

  const prefetchNextCharacter = useCallback(() => {
    prefetchAdjacentCharacter(nextCharacter);
  }, [nextCharacter, prefetchAdjacentCharacter]);

  const navigateToPreviousCharacter = useCallback(() => {
    if (!previousCharacter) return;
    replaceModalRoute(modalCharacterSequencePath(previousCharacter, sharePortraitVariant));
  }, [previousCharacter, replaceModalRoute, sharePortraitVariant]);

  const navigateToNextCharacter = useCallback(() => {
    if (!nextCharacter) return;
    replaceModalRoute(modalCharacterSequencePath(nextCharacter, sharePortraitVariant));
  }, [nextCharacter, replaceModalRoute, sharePortraitVariant]);

  const swipeToPreviousCharacter = useCallback(() => {
    if (!previousCharacter) {
      setDragX(0);
      return;
    }
    replaceModalRouteAfterSwipe(modalCharacterSequencePath(previousCharacter, sharePortraitVariant), 'previous');
  }, [previousCharacter, replaceModalRouteAfterSwipe, sharePortraitVariant]);

  const swipeToNextCharacter = useCallback(() => {
    if (!nextCharacter) {
      setDragX(0);
      return;
    }
    replaceModalRouteAfterSwipe(modalCharacterSequencePath(nextCharacter, sharePortraitVariant), 'next');
  }, [nextCharacter, replaceModalRouteAfterSwipe, sharePortraitVariant]);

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
            {version === null ? null : (
              <ShareButton
                characterName={view.name}
                fragment={shareFragment}
                version={version}
                portrait={sharePortraitVariant}
                triggerLabel={isFragmentShare ? t('shareSelectedLore') : t('share')}
                triggerClassName={`c-icon-button c-character-modal__control-btn${isFragmentShare ? ' is-share-fragment-active' : ''}`}
                dialogTitle={isFragmentShare ? t('shareCharacterLore', { p0: view.name }) : undefined}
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
            )}
            {entry.kind === 'workshop' ? (
              <WorkshopInfoButton
                entry={entry.workshop}
                openLinksInNewTab={surfacePolicy.opensPageLinksInNewTab}
                className="c-character-modal__control-btn"
              />
            ) : null}
            <FavoriteButton
              characterName={view.name}
              favoriteId={favoriteId}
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
    !isMobileViewport && showsCharacterSequence
      ? previousNavigationId
      : null,
    !isMobileViewport && showsCharacterSequence
      ? nextNavigationId
      : null,
    isMobileViewport && !isCollapsed ? scrollCueId : null,
  ].filter((id): id is string => id !== null).join(' ') || undefined;

  return (
    <ModalFrame
      ariaLabel={view.name}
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
          {version === null ? null : (
            <span className="c-desktop-only" aria-hidden={isMobileViewport} inert={isMobileViewport ? true : undefined}>
              <ShareButton
                characterName={view.name}
                fragment={shareFragment}
                version={version}
                portrait={sharePortraitVariant}
                triggerLabel={isFragmentShare ? t('shareSelectedLore') : t('share')}
                triggerClassName={`${MODAL_FRAME_ACTION_CLASS_NAME} c-icon-button c-character-modal__control-btn${isFragmentShare ? ' is-share-fragment-active' : ''}`}
                dialogTitle={isFragmentShare ? t('shareCharacterLore', { p0: view.name }) : undefined}
                preserveSelection={isFragmentShare}
                closeSignal={shareCloseSignal}
                onOpenChange={(open) => {
                  setIsShareDialogOpen(open);
                  if (open) prepareShareOpen();
                }}
              />
            </span>
          )}
          {entry.kind === 'workshop' ? (
            <span className="c-desktop-only" aria-hidden={isMobileViewport} inert={isMobileViewport ? true : undefined}>
              <WorkshopInfoButton
                entry={entry.workshop}
                openLinksInNewTab={surfacePolicy.opensPageLinksInNewTab}
                className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-character-modal__control-btn`}
              />
            </span>
          ) : null}
          <span className="c-desktop-only" aria-hidden={isMobileViewport} inert={isMobileViewport ? true : undefined}>
            <FavoriteButton
              characterName={view.name}
              favoriteId={favoriteId}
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
          {showsCharacterSequence ? (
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
            entry={entry}
            characterLinks={termLinks.characters}
            loreLinks={termLinks.lore}
            favorite={favorite}
            onToggleFavorite={toggleFavorite}
            onVersionChange={version === null ? undefined : changeVersion}
            workshopRelease={workshopRelease ?? undefined}
            availableVersions={availableVersions}
            onNavigateCharacterLink={navigateToCharacterLink}
            onNavigateLoreLink={navigateToLoreLink}
            onIntentPrefetchCharacterLink={prefetchCharacterLink}
            onIntentPrefetchLoreLink={prefetchLoreLink}
            shareLanding={shareLanding}
            onFragmentSelectionChange={version === null ? undefined : setSelectedShareFragment}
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
            mediaAction={character ? (
              <CharacterApplausePill
                character={character}
                variant="modal"
                triggerRef={statsTriggerRef}
                open={isStatsOpen}
                onOpenChange={setIsStatsOpen}
                onBeforeOpen={prepareStatsOpen}
              />
            ) : undefined}
            isMobileViewport={isMobileViewport}
            excludedPortraitThemes={excludedPortraitThemes}
            activePortraitVariant={portraitState.activeVariant}
            sharePortraitVariant={sharePortraitVariant}
            onPortraitVariantChange={character ? changePortraitVariant : undefined}
            onActivePortraitChange={changeActivePortrait}
            openLinksInNewTab={surfacePolicy.opensPageLinksInNewTab}
          />
    </ModalFrame>
  );
}
