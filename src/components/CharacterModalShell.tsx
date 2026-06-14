'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import type { VersionKey } from '../config/versions';
import type { CharacterRecord } from '../domain/character';
import { characterPath, versionPath } from '../domain/characterRoute';
import type { ShareLandingPayload } from '../domain/share';
import { CharacterDetailContent } from './CharacterDetailContent';
import { FavoriteButton } from './FavoriteButton';
import { ShareButton } from './ShareButton';
import { useUserPreferences } from './UserPreferencesProvider';

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const MODAL_NAVIGATION_DEPTH_STORAGE_KEY = 'daoyuan_modal_navigation_depth';
const MODAL_NAVIGATION_SESSION_STORAGE_KEY = 'daoyuan_modal_navigation_session';
const MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY = 'daoyuan_modal_navigation_pending_path';
const MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY = 'daoyuan_modal_navigation_pending_at';
const MODAL_NAVIGATION_PENDING_STALE_MS = 10_000;
const MODAL_ROUTE_SHARE_QUERY_KEYS = new Set(['share', 'fragment', 'message', 'rev', 'name', 'version', 'shareExpired']);
const MOBILE_MODAL_MAX_WIDTH_REM = 45;

type ModalNavigationSession = {
  currentPath: string;
  pathStack: string[];
};

type CharacterModalShellProps = {
  character: CharacterRecord;
  version: VersionKey;
  navigationCharacters: CharacterRecord[];
  shareLanding?: ShareLandingPayload;
};

function canonicalCharacterForName(characters: CharacterRecord[], name: string): CharacterRecord | undefined {
  return characters.find((item) => item.name === name || item.aliases.includes(name));
}

function normalizeModalNavigationDepth(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.trunc(value);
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

export function cleanModalRoutePath(path: string): string {
  const hashIndex = path.indexOf('#');
  const hash = hashIndex === -1 ? '' : path.slice(hashIndex);
  const pathWithSearch = hashIndex === -1 ? path : path.slice(0, hashIndex);
  const queryIndex = pathWithSearch.indexOf('?');

  if (queryIndex === -1) return path;

  const pathname = pathWithSearch.slice(0, queryIndex);
  const params = new URLSearchParams(pathWithSearch.slice(queryIndex + 1));

  for (const key of MODAL_ROUTE_SHARE_QUERY_KEYS) {
    params.delete(key);
  }

  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ''}${hash}`;
}

function getCurrentModalRoutePath(): string {
  if (typeof window === 'undefined') return '';
  return cleanModalRoutePath(`${window.location.pathname}${window.location.search}`);
}

function getCurrentCleanModalRouteSearch(): string {
  if (typeof window === 'undefined') return '';

  const params = new URLSearchParams(window.location.search);
  for (const key of MODAL_ROUTE_SHARE_QUERY_KEYS) {
    params.delete(key);
  }

  const query = params.toString();
  return query ? `?${query}` : '';
}

function modalRoutePathHasSearch(path: string): boolean {
  const hashIndex = path.indexOf('#');
  const pathWithSearch = hashIndex === -1 ? path : path.slice(0, hashIndex);
  return pathWithSearch.includes('?');
}

function appendSearchToModalRoutePath(path: string, search: string): string {
  const hashIndex = path.indexOf('#');
  if (hashIndex === -1) return `${path}${search}`;
  return `${path.slice(0, hashIndex)}${search}${path.slice(hashIndex)}`;
}

function buildModalRoutePushPath(path: string): string {
  const targetHasSearch = modalRoutePathHasSearch(path);
  const cleanPath = cleanModalRoutePath(path);
  if (targetHasSearch) return cleanPath;

  const currentSearch = getCurrentCleanModalRouteSearch();
  return currentSearch ? appendSearchToModalRoutePath(cleanPath, currentSearch) : cleanPath;
}

function parseModalNavigationSession(value: string | null): ModalNavigationSession | null {
  if (!value) return null;

  try {
    const parsed = JSON.parse(value) as { currentPath?: unknown; pathStack?: unknown };
    if (typeof parsed.currentPath === 'string') {
      const parsedStack = Array.isArray(parsed.pathStack)
        ? parsed.pathStack.filter((item): item is string => typeof item === 'string')
        : [];
      const pathStack = parsedStack.length > 0 ? parsedStack : [parsed.currentPath];
      return {
        currentPath: parsed.currentPath,
        pathStack,
      };
    }
  } catch {
    // Older session entries stored the current path as a plain string.
  }

  return {
    currentPath: value,
    pathStack: [value],
  };
}

function readModalNavigationState(): { depth: number; session: ModalNavigationSession | null } {
  if (typeof window === 'undefined') return { depth: 0, session: null };

  try {
    const storedDepth = window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY);
    const storedSession = window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY);
    return {
      depth: normalizeModalNavigationDepth(Number.parseInt(storedDepth ?? '', 10)),
      session: parseModalNavigationSession(storedSession),
    };
  } catch {
    return { depth: 0, session: null };
  }
}

function readModalNavigationPendingPath(): string | null {
  if (typeof window === 'undefined') return null;

  try {
    return window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY);
  } catch {
    return null;
  }
}

function readModalNavigationPendingAt(): number | null {
  if (typeof window === 'undefined') return null;

  try {
    const value = window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY);
    if (!value) return null;
    const timestamp = Number.parseInt(value, 10);
    return Number.isFinite(timestamp) ? timestamp : null;
  } catch {
    return null;
  }
}

function isModalNavigationPendingStale(): boolean {
  const pendingAt = readModalNavigationPendingAt();
  if (pendingAt === null) return true;
  return Date.now() - pendingAt > MODAL_NAVIGATION_PENDING_STALE_MS;
}

function writeModalNavigationPendingPath(pendingPath: string) {
  if (typeof window === 'undefined') return;

  try {
    window.sessionStorage.setItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY, pendingPath);
    window.sessionStorage.setItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY, String(Date.now()));
  } catch {
    // Session storage can be unavailable in private or constrained browser contexts.
  }
}

function clearModalNavigationPendingPath() {
  if (typeof window === 'undefined') return;

  try {
    window.sessionStorage.removeItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY);
    window.sessionStorage.removeItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY);
  } catch {
    // Session storage can be unavailable in private or constrained browser contexts.
  }
}

function clearModalNavigationState() {
  if (typeof window === 'undefined') return;

  try {
    window.sessionStorage.removeItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY);
    window.sessionStorage.removeItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY);
    window.sessionStorage.removeItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY);
    window.sessionStorage.removeItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY);
  } catch {
    // Session storage can be unavailable in private or constrained browser contexts.
  }
}

function writeModalNavigationState(depth: number, session?: ModalNavigationSession, pendingPath?: string) {
  if (typeof window === 'undefined') return;

  try {
    const normalizedDepth = normalizeModalNavigationDepth(depth);
    if (session && (normalizedDepth > 0 || typeof pendingPath === 'string')) {
      window.sessionStorage.setItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY, String(normalizedDepth));
      window.sessionStorage.setItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY, JSON.stringify(session));
      if (typeof pendingPath === 'string') {
        writeModalNavigationPendingPath(pendingPath);
      } else {
        clearModalNavigationPendingPath();
      }
      return;
    }
    clearModalNavigationState();
  } catch {
    // Session storage can be unavailable in private or constrained browser contexts.
  }
}

function reconcileStaleModalNavigationPendingState(): number {
  const currentPath = getCurrentModalRoutePath();
  const { session } = readModalNavigationState();
  const currentPathIndex = session?.pathStack.lastIndexOf(currentPath) ?? -1;

  if (!session || currentPathIndex === -1) {
    clearModalNavigationState();
    return 0;
  }

  const pathStack = session.pathStack.slice(0, currentPathIndex + 1);
  const depth = normalizeModalNavigationDepth(currentPathIndex);
  const reconciledSession = {
    currentPath,
    pathStack: pathStack.length > 0 ? pathStack : [currentPath],
  };

  if (depth > 0) {
    writeModalNavigationState(depth, reconciledSession);
    return depth;
  }

  clearModalNavigationState();
  return 0;
}

function buildNextModalNavigationSession(nextPath: string): ModalNavigationSession {
  const currentPath = getCurrentModalRoutePath();
  const { session } = readModalNavigationState();
  const pathStack = session?.currentPath === currentPath && session.pathStack.length > 0
    ? session.pathStack
    : [currentPath];

  return {
    currentPath: nextPath,
    pathStack: [...pathStack, nextPath],
  };
}

function buildPreviousModalNavigationSession(): ModalNavigationSession {
  const currentPath = getCurrentModalRoutePath();
  const { session } = readModalNavigationState();
  const pathStack = session?.pathStack.length ? [...session.pathStack] : [currentPath];

  if (pathStack.length > 1) {
    pathStack.pop();
  }

  const previousPath = pathStack.length > 1 || session?.currentPath === currentPath
    ? (pathStack.at(-1) ?? currentPath)
    : currentPath;
  return {
    currentPath: previousPath,
    pathStack: pathStack.length > 0 ? pathStack : [previousPath],
  };
}

function isHiddenFromModalFocus(element: HTMLElement): boolean {
  return Boolean(element.closest('[aria-hidden="true"], [inert]'));
}

export function CharacterModalShell({
  character,
  version,
  navigationCharacters,
  shareLanding,
}: CharacterModalShellProps) {
  const router = useRouter();
  const routerRef = useRef(router);
  const focusScopeRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const [modalNavigationDepth, setModalNavigationDepth] = useState(0);
  const isMobileViewport = useSyncExternalStore(
    subscribeToModalViewportChanges,
    isMobileModalViewport,
    getModalViewportServerSnapshot,
  );
  const modalNavigationDepthRef = useRef(modalNavigationDepth);
  const { favoriteNames, toggleFavorite } = useUserPreferences();
  const favorite = favoriteNames.has(character.name);
  const backgroundPath = versionPath(version);
  const backgroundPathRef = useRef(backgroundPath);

  useEffect(() => {
    routerRef.current = router;
    backgroundPathRef.current = backgroundPath;
  }, [backgroundPath, router]);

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

  const pushModalRoute = useCallback((path: string) => {
    if (readModalNavigationPendingPath()) {
      if (!isModalNavigationPendingStale()) return;
      const depth = reconcileStaleModalNavigationPendingState();
      modalNavigationDepthRef.current = depth;
      setModalNavigationDepth(depth);
    }

    const cleanPath = buildModalRoutePushPath(path);
    writePendingModalNavigationState(
      modalNavigationDepthRef.current + 1,
      buildNextModalNavigationSession(cleanPath),
      cleanPath,
    );
    routerRef.current.push(cleanPath);
  }, [writePendingModalNavigationState]);

  const closeModal = useCallback(() => {
    if (readModalNavigationPendingPath()) {
      if (!isModalNavigationPendingStale()) return;
      const depth = reconcileStaleModalNavigationPendingState();
      modalNavigationDepthRef.current = depth;
      setModalNavigationDepth(depth);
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
  }, [updateModalNavigationState]);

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
    const target = canonicalCharacterForName(navigationCharacters, name);
    if (!target || target.name === character.name) return;
    pushModalRoute(characterPath(version, target.name));
  }, [character.name, navigationCharacters, pushModalRoute, version]);

  const changeVersion = useCallback((nextVersion: VersionKey, characterName: string) => {
    pushModalRoute(characterPath(nextVersion, characterName));
  }, [pushModalRoute]);

  const orderedCharacters = useMemo(() => navigationCharacters, [navigationCharacters]);
  const currentNavigationIndex = useMemo(
    () => orderedCharacters.findIndex((item) => item.name === character.name),
    [character.name, orderedCharacters],
  );
  const canNavigateCharacters = orderedCharacters.length > 1 && currentNavigationIndex !== -1;
  const previousCharacter = canNavigateCharacters
    ? orderedCharacters[(currentNavigationIndex - 1 + orderedCharacters.length) % orderedCharacters.length]
    : undefined;
  const nextCharacter = canNavigateCharacters
    ? orderedCharacters[(currentNavigationIndex + 1) % orderedCharacters.length]
    : undefined;

  const navigateToPreviousCharacter = useCallback(() => {
    if (!previousCharacter) return;
    pushModalRoute(characterPath(version, previousCharacter.name));
  }, [previousCharacter, pushModalRoute, version]);

  const navigateToNextCharacter = useCallback(() => {
    if (!nextCharacter) return;
    pushModalRoute(characterPath(version, nextCharacter.name));
  }, [nextCharacter, pushModalRoute, version]);

  useEffect(() => {
    const currentPath = getCurrentModalRoutePath();
    const { depth, session } = readModalNavigationState();
    const pendingPath = readModalNavigationPendingPath();
    const canAcceptPendingNavigation = session?.currentPath === currentPath
      && pendingPath === currentPath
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
      && session?.currentPath === currentPath
      && session.pathStack.length === depth + 1
      && session.pathStack.at(-1) === currentPath;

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
  }, []);

  useEffect(() => {
    priorFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const scrollY = window.scrollY;
    const previousBodyStyle = {
      overflow: document.body.style.overflow,
      position: document.body.style.position,
      top: document.body.style.top,
      width: document.body.style.width,
    };

    closeButtonRef.current?.focus();
    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = '100%';

    function focusableElements() {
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
      document.body.style.overflow = previousBodyStyle.overflow;
      document.body.style.position = previousBodyStyle.position;
      document.body.style.top = previousBodyStyle.top;
      document.body.style.width = previousBodyStyle.width;
      if (scrollY > 0) window.scrollTo(0, scrollY);
      priorFocusRef.current?.focus();
    };
  }, [closeModal]);

  const mobileNavigationHidden = !isMobileViewport;
  const desktopNavigationHidden = isMobileViewport;

  return (
    <div className="l-modal-backdrop" role="presentation" onMouseDown={closeModal}>
      <div ref={focusScopeRef} className="l-modal-wrapper" onMouseDown={(event) => event.stopPropagation()}>
        <section
          ref={dialogRef}
          className="c-character-modal c-character-modal--fg c-character-modal--route is-collapsed"
          role="dialog"
          aria-modal="true"
          aria-label={character.name}
          tabIndex={0}
        >
          <div className="c-character-modal__absolute-controls">
            <ShareButton
              characterName={character.name}
              version={version}
              triggerClassName="c-icon-button c-character-modal__control-btn"
            />
            <FavoriteButton
              characterName={character.name}
              favorite={favorite}
              onToggleFavorite={toggleFavorite}
              className="c-character-modal__control-btn"
            />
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
          <button
            type="button"
            className="c-modal-wrapper__mobile-nav-overlay-btn c-modal-wrapper__mobile-nav-overlay-btn--prev"
            onClick={navigateToPreviousCharacter}
            disabled={!canNavigateCharacters}
            aria-label="上一个角色"
            aria-hidden={mobileNavigationHidden}
            tabIndex={mobileNavigationHidden ? -1 : 0}
          >
            <ChevronLeft aria-hidden="true" className="w-5 h-5" />
          </button>
          <button
            type="button"
            className="c-modal-wrapper__mobile-nav-overlay-btn c-modal-wrapper__mobile-nav-overlay-btn--next"
            onClick={navigateToNextCharacter}
            disabled={!canNavigateCharacters}
            aria-label="下一个角色"
            aria-hidden={mobileNavigationHidden}
            tabIndex={mobileNavigationHidden ? -1 : 0}
          >
            <ChevronRight aria-hidden="true" className="w-5 h-5" />
          </button>
          <CharacterDetailContent
            character={character}
            version={version}
            navigationCharacters={orderedCharacters}
            favorite={favorite}
            onToggleFavorite={toggleFavorite}
            onVersionChange={changeVersion}
            onNavigate={navigateToCharacter}
            shareLanding={shareLanding}
            showDesktopActions={false}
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
    </div>
  );
}
