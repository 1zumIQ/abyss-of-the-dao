'use client';

import { type CSSProperties, type MouseEvent, type SyntheticEvent, type TouchEvent as ReactTouchEvent, type UIEvent, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, ChevronUp, EllipsisVertical, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useQueryState, parseAsArrayOf, parseAsString, parseAsBoolean } from 'nuqs';
import { Button } from '@/components/ui/button';
import { VERSION_LABELS, type VersionKey } from '../config/versions';
import { characterImageFor, type CharacterRecord, GENDERS, WORLDS, REALM_TIERS, AFFILIATIONS } from '../domain/character';
import { filterCharacters } from '../domain/filterCharacters';
import { characterPath, versionPath } from '../domain/characterRoute';
import type { ShareLandingPayload } from '../domain/share';
import { CharacterDetailContent } from './CharacterDetailContent';
import { FavoriteButton } from './FavoriteButton';
import { ModalVersionSelect } from './ModalVersionSelect';
import { ShareButton } from './ShareButton';
import { useUserPreferences } from './UserPreferencesProvider';
import { prefetchFullRoute } from '../navigation/prefetch';

function useQueryStateSetReadonly<T extends string>(
  key: string,
  defaultValue: readonly T[]
) {
  const [arrayValue] = useQueryState(
    key,
    parseAsArrayOf(parseAsString)
      .withDefault(defaultValue as T[])
  );

  return useMemo(() => new Set(arrayValue as T[]), [arrayValue]);
}

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const MODAL_NAVIGATION_DEPTH_STORAGE_KEY = 'daoyuan_modal_navigation_depth';
const MODAL_NAVIGATION_SESSION_STORAGE_KEY = 'daoyuan_modal_navigation_session';
const MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY = 'daoyuan_modal_navigation_pending_path';
const MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY = 'daoyuan_modal_navigation_pending_at';
const MODAL_CLOSE_TO_PATH_STORAGE_KEY = 'daoyuan_modal_close_to_path';
const MODAL_NAVIGATION_PENDING_STALE_MS = 10_000;
const MODAL_VERSION_QUERY_KEY = 'modalVersion';
const MODAL_SEQUENCE_VERSION_QUERY_KEY = 'modalSequenceVersion';
const MODAL_ROUTE_SHARE_QUERY_KEYS = new Set(['share', 'fragment', 'message', 'rev', 'name', 'version', 'shareExpired']);
const MODAL_ROUTE_NAVIGATION_OPTIONS = { scroll: false } as const;
const MOBILE_MODAL_MAX_WIDTH_REM = 45;
const DEFAULT_MODAL_MEDIA_ASPECT = 0.667;
const MIN_MODAL_MEDIA_ASPECT = 0.62;
const MAX_MODAL_MEDIA_ASPECT = 0.78;
const MOBILE_EXPAND_SCROLL_TOLERANCE = 2;
const MOBILE_COLLAPSE_TRANSITION_MS = 840;
const MODAL_ROUTE_SLIDE_TRANSITION_MS = 240;

type ModalNavigationSession = {
  currentPath: string;
  pathStack: string[];
};

export type ModalRouteNavigationEntry = {
  version: VersionKey;
  name: string;
};

type ModalMediaStyle = CSSProperties & {
  '--modal-media-aspect': string;
  '--modal-image-aspect': string;
  '--modal-image-height-ratio': string;
};

type ModalImageSize = {
  width: number;
  height: number;
};

type ModalRouteScope = 'changelog';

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

type DeferredModalCleanup = {
  cancelled: boolean;
  restorePageScroll: () => void;
  restoreFocus?: () => void;
};

type ModalPageScrollLockState = {
  count: number;
  keepPageScrollPinned: () => void;
  previousBodyOverflow: string;
  previousDocumentOverflow: string;
};

let modalPageScrollLockState: ModalPageScrollLockState | null = null;

type CharacterModalShellProps = {
  character: CharacterRecord;
  version: VersionKey;
  navigationVersion?: VersionKey;
  navigationCharacters: CharacterRecord[];
  routeNavigationEntries?: readonly ModalRouteNavigationEntry[];
  shareLanding?: ShareLandingPayload;
  availableVersions?: readonly VersionKey[];
  closeToPath?: import('next').Route;
  initialImageSize?: ModalImageSize;
  modalRouteScope?: ModalRouteScope;
};

type MissingCharacterModalShellProps = {
  name: string;
  version: VersionKey;
  availableVersions: readonly VersionKey[];
  closeToPath?: import('next').Route;
  modalRouteScope?: ModalRouteScope;
};

function canonicalCharacterForName(characters: CharacterRecord[], name: string): CharacterRecord | undefined {
  return characters.find((item) => item.name === name || item.aliases.includes(name));
}

function normalizeModalNavigationDepth(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.trunc(value);
}

function clampModalMediaAspect(width: number, height: number): number {
  if (width <= 0 || height <= 0) return DEFAULT_MODAL_MEDIA_ASPECT;
  return Math.min(MAX_MODAL_MEDIA_ASPECT, Math.max(MIN_MODAL_MEDIA_ASPECT, width / height));
}

function getModalImageAspect(width: number, height: number): number {
  if (width <= 0 || height <= 0) return DEFAULT_MODAL_MEDIA_ASPECT;
  return width / height;
}

function isValidModalImageSize(size: ModalImageSize | undefined): size is ModalImageSize {
  return Boolean(
    size &&
    Number.isFinite(size.width) &&
    Number.isFinite(size.height) &&
    size.width > 0 &&
    size.height > 0,
  );
}

function getInitialModalMediaAspect(size: ModalImageSize | undefined): number {
  if (!isValidModalImageSize(size)) return DEFAULT_MODAL_MEDIA_ASPECT;
  return clampModalMediaAspect(size.width, size.height);
}

function getInitialModalImageAspect(size: ModalImageSize | undefined): number {
  if (!isValidModalImageSize(size)) return DEFAULT_MODAL_MEDIA_ASPECT;
  return getModalImageAspect(size.width, size.height);
}

function formatModalMediaAspect(aspect: number): string {
  return aspect.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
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

function lockModalPageScroll(): () => void {
  if (!modalPageScrollLockState) {
    const lockedScrollY = window.scrollY;
    let restoringScroll = false;

    function keepPageScrollPinned() {
      if (restoringScroll || Math.abs(window.scrollY - lockedScrollY) < 0.5) return;
      restoringScroll = true;
      window.scrollTo({ top: lockedScrollY, left: window.scrollX, behavior: 'auto' });
      queueMicrotask(() => {
        restoringScroll = false;
      });
    }

    modalPageScrollLockState = {
      count: 0,
      keepPageScrollPinned,
      previousBodyOverflow: document.body.style.overflow,
      previousDocumentOverflow: document.documentElement.style.overflow,
    };

    window.addEventListener('scroll', keepPageScrollPinned, { capture: true, passive: true });
  }

  const lockState = modalPageScrollLockState;
  lockState.count += 1;
  document.documentElement.style.overflow = 'hidden';
  document.body.style.overflow = 'hidden';

  let released = false;

  return () => {
    if (released || modalPageScrollLockState !== lockState) return;
    released = true;
    lockState.count = Math.max(0, lockState.count - 1);

    if (lockState.count > 0) {
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
      return;
    }

    window.removeEventListener('scroll', lockState.keepPageScrollPinned, true);
    document.documentElement.style.overflow = lockState.previousDocumentOverflow;
    document.body.style.overflow = lockState.previousBodyOverflow;
    modalPageScrollLockState = null;
  };
}

function lockModalPageScrollWithReplayGuard(cleanupRef: { current: DeferredModalCleanup | null }): () => void {
  const pendingCleanup = cleanupRef.current;

  if (pendingCleanup) {
    pendingCleanup.cancelled = true;
    cleanupRef.current = null;
    return pendingCleanup.restorePageScroll;
  }

  return lockModalPageScroll();
}

function deferModalCleanup(
  cleanupRef: { current: DeferredModalCleanup | null },
  restorePageScroll: () => void,
  restoreFocus?: () => void,
) {
  const pendingCleanup: DeferredModalCleanup = {
    cancelled: false,
    restorePageScroll,
    restoreFocus,
  };

  if (cleanupRef.current) {
    cleanupRef.current.cancelled = true;
  }
  cleanupRef.current = pendingCleanup;

  queueMicrotask(() => {
    if (pendingCleanup.cancelled || cleanupRef.current !== pendingCleanup) return;
    cleanupRef.current = null;
    restorePageScroll();
    restoreFocus?.();
  });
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

function buildModalRoutePushPath(path: string): import('next').Route {
  const targetHasSearch = modalRoutePathHasSearch(path);
  const cleanPath = cleanModalRoutePath(path);
  if (targetHasSearch) return cleanPath as import('next').Route;

  const currentSearch = getCurrentCleanModalRouteSearch();
  return (currentSearch ? appendSearchToModalRoutePath(cleanPath, currentSearch) : cleanPath) as import('next').Route;
}

function updateModalRouteSearchParams(path: string, updates: Record<string, string | null>): import('next').Route {
  const hashIndex = path.indexOf('#');
  const hash = hashIndex === -1 ? '' : path.slice(hashIndex);
  const pathWithSearch = hashIndex === -1 ? path : path.slice(0, hashIndex);
  const queryIndex = pathWithSearch.indexOf('?');
  const pathname = queryIndex === -1 ? pathWithSearch : pathWithSearch.slice(0, queryIndex);
  const params = queryIndex === -1
    ? new URLSearchParams(getCurrentCleanModalRouteSearch().slice(1))
    : new URLSearchParams(pathWithSearch.slice(queryIndex + 1));

  for (const [key, value] of Object.entries(updates)) {
    if (value === null) {
      params.delete(key);
    } else {
      params.set(key, value);
    }
  }

  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ''}${hash}` as import('next').Route;
}

function withCurrentModalVersion(path: string, modalVersion: VersionKey, sequenceVersion: VersionKey): import('next').Route {
  return updateModalRouteSearchParams(cleanModalRoutePath(path), {
    [MODAL_VERSION_QUERY_KEY]: modalVersion,
    [MODAL_SEQUENCE_VERSION_QUERY_KEY]: sequenceVersion,
  });
}

function withoutCurrentModalVersion(path: string): import('next').Route {
  return updateModalRouteSearchParams(cleanModalRoutePath(path), {
    [MODAL_VERSION_QUERY_KEY]: null,
  });
}

function withInheritedCurrentModalVersion(path: string, modalVersion: VersionKey, sequenceVersion: VersionKey): import('next').Route {
  return modalVersion === sequenceVersion
    ? withoutCurrentModalVersion(path)
    : withCurrentModalVersion(path, modalVersion, sequenceVersion);
}

type ScopedModalRouteTarget = {
  href: import('next').Route;
  displayPath?: import('next').Route;
};

function splitModalRoutePath(path: string): {
  pathname: string;
  params: URLSearchParams;
  hash: string;
} {
  const hashIndex = path.indexOf('#');
  const hash = hashIndex === -1 ? '' : path.slice(hashIndex);
  const pathWithSearch = hashIndex === -1 ? path : path.slice(0, hashIndex);
  const queryIndex = pathWithSearch.indexOf('?');

  return {
    pathname: queryIndex === -1 ? pathWithSearch : pathWithSearch.slice(0, queryIndex),
    params: queryIndex === -1 ? new URLSearchParams() : new URLSearchParams(pathWithSearch.slice(queryIndex + 1)),
    hash,
  };
}

function pathWithParams(pathname: string, params: URLSearchParams, hash: string): string {
  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ''}${hash}`;
}

function resolveChangelogModalRoute(path: string): ScopedModalRouteTarget {
  const { pathname, params, hash } = splitModalRoutePath(path);
  params.delete(MODAL_VERSION_QUERY_KEY);
  params.delete(MODAL_SEQUENCE_VERSION_QUERY_KEY);
  const displayPath = pathWithParams(pathname, params, hash) as import('next').Route;
  const match = /^\/([^/]+)\/characters\/([^/?#]+)$/.exec(pathname);

  if (!match) {
    return { href: displayPath };
  }

  const [, routeVersion, routeName] = match;
  const query = params.toString();
  return {
    href: `/changelog/(..)${routeVersion}/characters/${routeName}${query ? `?${query}` : ''}${hash}` as import('next').Route,
    displayPath,
  };
}

function resolveScopedModalRoute(path: string, scope: ModalRouteScope | undefined): ScopedModalRouteTarget {
  const cleanPath = buildModalRoutePushPath(path);
  if (scope === 'changelog') {
    return resolveChangelogModalRoute(cleanPath);
  }
  return { href: cleanPath };
}

function scheduleModalDisplayPath(displayPath: import('next').Route | undefined) {
  if (typeof window === 'undefined' || !displayPath) return;

  const replacePath = () => {
    window.history.replaceState(window.history.state, '', displayPath);
  };

  if (typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(replacePath);
  } else {
    window.setTimeout(replacePath, 0);
  }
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

function readModalCloseToPath(): import('next').Route | undefined {
  if (typeof window === 'undefined') return undefined;

  try {
    const value = window.sessionStorage.getItem(MODAL_CLOSE_TO_PATH_STORAGE_KEY);
    return value?.startsWith('/') ? (value as import('next').Route) : undefined;
  } catch {
    return undefined;
  }
}

function writeModalCloseToPath(path: import('next').Route | undefined) {
  if (typeof window === 'undefined' || !path) return;

  try {
    window.sessionStorage.setItem(MODAL_CLOSE_TO_PATH_STORAGE_KEY, path);
  } catch {
    // Session storage can be unavailable in private or constrained browser contexts.
  }
}

function clearModalCloseToPath() {
  if (typeof window === 'undefined') return;

  try {
    window.sessionStorage.removeItem(MODAL_CLOSE_TO_PATH_STORAGE_KEY);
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

export function MissingCharacterModalShell({
  name,
  version,
  availableVersions,
  closeToPath,
  modalRouteScope,
}: MissingCharacterModalShellProps) {
  const router = useRouter();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const cleanupRef = useRef<DeferredModalCleanup | null>(null);
  const availableVersionSet = useMemo(() => new Set(availableVersions), [availableVersions]);
  const backgroundPath = versionPath(version);

  const closeModal = useCallback(() => {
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
  }, [backgroundPath, closeToPath, router]);

  const changeVersion = useCallback((nextVersion: VersionKey) => {
    if (nextVersion === version) return;
    if (!availableVersionSet.has(nextVersion)) return;

    clearModalNavigationState();
    const targetPath = modalRouteScope === 'changelog'
      ? withoutCurrentModalVersion(characterPath(nextVersion, name))
      : withCurrentModalVersion(characterPath(nextVersion, name), nextVersion, version);
    const targetRoute = resolveScopedModalRoute(targetPath, modalRouteScope);
    router.replace(targetRoute.href, MODAL_ROUTE_NAVIGATION_OPTIONS);
    scheduleModalDisplayPath(targetRoute.displayPath);
  }, [availableVersionSet, modalRouteScope, name, router, version]);

  useEffect(() => {
    if (modalRouteScope !== 'changelog') return;
    scheduleModalDisplayPath(characterPath(version, name) as import('next').Route);
  }, [modalRouteScope, name, version]);

  useEffect(() => {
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
  }, [closeModal, closeToPath]);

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
  navigationVersion,
  navigationCharacters,
  routeNavigationEntries: routeNavigationEntriesProp,
  shareLanding,
  availableVersions,
  closeToPath,
  initialImageSize,
  modalRouteScope,
}: CharacterModalShellProps) {
  const router = useRouter();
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
  const { favoriteNames, toggleFavorite } = useUserPreferences();
  const favorite = favoriteNames.has(character.name);
  const modalSequenceVersion = navigationVersion ?? version;
  const modalSequenceCharacters = navigationCharacters;
  const backgroundPath = versionPath(modalSequenceVersion);
  const backgroundPathRef = useRef(backgroundPath);
  const availableVersionSet = useMemo(() => (
    availableVersions ? new Set(availableVersions) : null
  ), [availableVersions]);
  const image = characterImageFor(character, version);
  const characterStateKey = `${version}:${character.id}:${character.name}:${image ?? ''}`;
  const [previousCharacterStateKey, setPreviousCharacterStateKey] = useState(characterStateKey);
  const [imageFailed, setImageFailed] = useState(false);
  const initialSize = initialImageSize ?? character.imageSize ?? character.imageThumbSize;
  const [mediaAspect, setMediaAspect] = useState(() => getInitialModalMediaAspect(initialSize));
  const [imageAspect, setImageAspect] = useState(() => getInitialModalImageAspect(initialSize));
  const [isLargeImageLoaded, setIsLargeImageLoaded] = useState(false);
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

  if (characterStateKey !== previousCharacterStateKey) {
    setPreviousCharacterStateKey(characterStateKey);
    setImageFailed(false);
    setIsLargeImageLoaded(false);
    const nextSize = initialImageSize ?? character.imageSize ?? character.imageThumbSize;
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
  }

  useEffect(() => {
    gestureType.current = 'none';
    isPreviewOpenRef.current = false;
    isInitialPreviewFocusPassRef.current = true;
  }, [characterStateKey]);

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
    };
  }, [clearCollapseTransition, clearExpandTransition, clearRouteNavigationTimeout]);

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
    scheduleModalDisplayPath(targetRoute.displayPath);
  }, [modalRouteScope, writePendingModalNavigationState]);

  const replaceModalRoute = useCallback((path: string) => {
    const targetRoute = resolveScopedModalRoute(path, modalRouteScope);
    const routeHistoryPath = targetRoute.displayPath ?? targetRoute.href;
    clearRouteNavigationTimeout();
    replaceCurrentModalNavigationEntry(routeHistoryPath);
    routerRef.current.replace(targetRoute.href, MODAL_ROUTE_NAVIGATION_OPTIONS);
    scheduleModalDisplayPath(targetRoute.displayPath);
  }, [clearRouteNavigationTimeout, modalRouteScope, replaceCurrentModalNavigationEntry]);

  const replaceModalRouteAfterSwipe = useCallback((path: string, direction: 'next' | 'previous') => {
    if (animState !== 'is-idle') return;
    const targetRoute = resolveScopedModalRoute(path, modalRouteScope);
    const routeHistoryPath = targetRoute.displayPath ?? targetRoute.href;

    clearRouteNavigationTimeout();
    replaceCurrentModalNavigationEntry(routeHistoryPath);
    setAnimState(direction === 'next' ? 'is-exit-left-swipe' : 'is-exit-right-swipe');
    setDragX(direction === 'next' ? -window.innerWidth : window.innerWidth);

    routeNavigationTimeoutRef.current = window.setTimeout(() => {
      routeNavigationTimeoutRef.current = null;
      routerRef.current.replace(targetRoute.href, MODAL_ROUTE_NAVIGATION_OPTIONS);
      scheduleModalDisplayPath(targetRoute.displayPath);
    }, MODAL_ROUTE_SLIDE_TRANSITION_MS);
  }, [animState, clearRouteNavigationTimeout, modalRouteScope, replaceCurrentModalNavigationEntry]);

  const closeModal = useCallback(() => {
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
  }, [clearRouteNavigationTimeout, closeToPath, updateModalNavigationState]);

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
    const targetPath = modalRouteScope === 'changelog'
      ? withoutCurrentModalVersion(characterPath(version, target.name))
      : withInheritedCurrentModalVersion(characterPath(version, target.name), version, modalSequenceVersion);
    pushLinkedModalRoute(targetPath);
  }, [character.name, modalRouteScope, modalSequenceVersion, navigationCharacters, pushLinkedModalRoute, version]);

  const changeVersion = useCallback((nextVersion: VersionKey, characterName: string) => {
    if (nextVersion === version) return;
    if (availableVersionSet && !availableVersionSet.has(nextVersion)) return;
    const targetPath = modalRouteScope === 'changelog'
      ? withoutCurrentModalVersion(characterPath(nextVersion, characterName))
      : withCurrentModalVersion(characterPath(nextVersion, characterName), nextVersion, modalSequenceVersion);
    replaceModalRoute(targetPath);
  }, [availableVersionSet, modalRouteScope, modalSequenceVersion, replaceModalRoute, version]);

  const [query] = useQueryState('q', { defaultValue: '' });
  const genders = useQueryStateSetReadonly('gender', GENDERS);
  const worlds = useQueryStateSetReadonly('world', WORLDS);
  const realms = useQueryStateSetReadonly('realm', REALM_TIERS);
  const affiliations = useQueryStateSetReadonly('affiliation', AFFILIATIONS);
  const [favoritesOnly] = useQueryState(
    'favorites',
    parseAsBoolean.withDefault(false)
  );

  const orderedCharacters = useMemo(() => {
    return filterCharacters(modalSequenceCharacters, {
      query,
      genders,
      worlds,
      realms,
      affiliations,
      favoritesOnly,
      favoriteNames,
    });
  }, [modalSequenceCharacters, query, genders, worlds, realms, affiliations, favoritesOnly, favoriteNames]);

  const routeNavigationEntries = useMemo<readonly ModalRouteNavigationEntry[]>(() => {
    if (routeNavigationEntriesProp) return routeNavigationEntriesProp;
    return orderedCharacters.map((item) => ({
      version: modalSequenceVersion,
      name: item.name,
    }));
  }, [modalSequenceVersion, orderedCharacters, routeNavigationEntriesProp]);
  const routeNavigationCurrentVersion = routeNavigationEntriesProp ? version : modalSequenceVersion;

  const currentNavigationIndex = useMemo(
    () => routeNavigationEntries.findIndex((item) => (
      item.name === character.name && item.version === routeNavigationCurrentVersion
    )),
    [character.name, routeNavigationCurrentVersion, routeNavigationEntries],
  );

  const canNavigateCharacters = routeNavigationEntries.length > 1;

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
      if (!target || (target.name === character.name && target.version === routeNavigationCurrentVersion)) continue;
      routeTargets.add(buildModalRoutePushPath(
        resolveScopedModalRoute(
          withoutCurrentModalVersion(characterPath(target.version, target.name)),
          modalRouteScope,
        ).href,
      ));
    }

    for (const routeTarget of routeTargets) {
      prefetchFullRoute(routerRef.current, routeTarget);
    }
  }, [canNavigateCharacters, character.name, modalRouteScope, nextCharacter, previousCharacter, routeNavigationCurrentVersion]);

  const navigateToPreviousCharacter = useCallback(() => {
    if (!previousCharacter) return;
    replaceModalRoute(withoutCurrentModalVersion(characterPath(previousCharacter.version, previousCharacter.name)));
  }, [previousCharacter, replaceModalRoute]);

  const navigateToNextCharacter = useCallback(() => {
    if (!nextCharacter) return;
    replaceModalRoute(withoutCurrentModalVersion(characterPath(nextCharacter.version, nextCharacter.name)));
  }, [nextCharacter, replaceModalRoute]);

  const swipeToPreviousCharacter = useCallback(() => {
    if (!previousCharacter) {
      setDragX(0);
      return;
    }
    replaceModalRouteAfterSwipe(withoutCurrentModalVersion(characterPath(previousCharacter.version, previousCharacter.name)), 'previous');
  }, [previousCharacter, replaceModalRouteAfterSwipe]);

  const swipeToNextCharacter = useCallback(() => {
    if (!nextCharacter) {
      setDragX(0);
      return;
    }
    replaceModalRouteAfterSwipe(withoutCurrentModalVersion(characterPath(nextCharacter.version, nextCharacter.name)), 'next');
  }, [nextCharacter, replaceModalRouteAfterSwipe]);

  useEffect(() => {
    if (modalRouteScope !== 'changelog') return;
    scheduleModalDisplayPath(characterPath(version, character.name) as import('next').Route);
  }, [character.name, modalRouteScope, version]);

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
  }, []);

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
  }, [clearCollapseTransition, clearExpandTransition, dismissSharedMessagePopover, focusDialogOutsideSummary, isCollapsing, isExpanding, snapContentToDetailsAnchor]);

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
  }, [clearCollapseTransition, clearExpandTransition, dismissSharedMessagePopover, isCollapsing, isExpanding, snapContentToFirstAnchor]);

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
          setIsDraggingCard(true);
        } else {
          gestureType.current = 'vertical';
        }
      }
    }

    if (gestureType.current === 'horizontal') {
      setDragX(diffX);
      if (event.cancelable) event.preventDefault();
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
  }, [expandToFirstAnchor, isCollapsed, isCollapsing, isExpanding, moveExpandedAnchor]);

  const handleMobileTouchEnd = useCallback((_event: TouchEvent) => {
    const wasHorizontal = gestureType.current === 'horizontal';
    setIsDraggingCard(false);
    gestureType.current = 'none';

    if (!isMobileModalViewport() || isCollapsing || isExpanding) {
      setDragX(0);
      return;
    }

    if (wasHorizontal) {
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
  }, [dragX, isCollapsing, isExpanding, swipeToNextCharacter, swipeToPreviousCharacter]);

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
    };

    if (typeof imageElement.decode === 'function') {
      void imageElement.decode().then(commitDecodedImage, commitDecodedImage);
      return;
    }

    commitDecodedImage();
  }, []);

  useEffect(() => {
    syncModalImageSize(imgRef.current);
  }, [characterStateKey, image, imageFailed, syncModalImageSize]);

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
    const fallbackSize = initialImageSize ?? character.imageSize ?? character.imageThumbSize;
    setMediaAspect(getInitialModalMediaAspect(fallbackSize));
    setImageAspect(getInitialModalImageAspect(fallbackSize));
  }

  const closePreview = useCallback(() => {
    setIsPreviewOpen(false);
    setIsZoomed(false);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
  }, []);

  const handlePreviewImageMouseDown = useCallback((event: MouseEvent<HTMLImageElement>) => {
    mouseDownPos.current = { x: event.clientX, y: event.clientY };
    if (!isZoomed) return;
    event.preventDefault();
    setIsDragging(true);
    dragStart.current = { x: event.clientX - pan.x, y: event.clientY - pan.y };
  }, [isZoomed, pan.x, pan.y]);

  const handlePreviewImageMouseMove = useCallback((event: MouseEvent<HTMLImageElement>) => {
    if (!isDragging) return;
    const newX = event.clientX - dragStart.current.x;
    const newY = event.clientY - dragStart.current.y;
    setPan({ x: newX, y: newY });
  }, [isDragging]);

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
  }, [isZoomed]);

  const handlePreviewImageTouchStart = useCallback((event: ReactTouchEvent<HTMLImageElement>) => {
    event.preventDefault();
    const touch = event.touches[0];
    previewTouchStartPos.current = { x: touch.clientX, y: touch.clientY };
    if (!isZoomed) return;
    setIsDragging(true);
    dragStart.current = { x: touch.clientX - pan.x, y: touch.clientY - pan.y };
  }, [isZoomed, pan.x, pan.y]);

  const handlePreviewImageTouchMove = useCallback((event: ReactTouchEvent<HTMLImageElement>) => {
    event.preventDefault();
    if (!isDragging) return;
    const touch = event.touches[0];
    const newX = touch.clientX - dragStart.current.x;
    const newY = touch.clientY - dragStart.current.y;
    setPan({ x: newX, y: newY });
  }, [isDragging]);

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
  }, [isZoomed]);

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
  }, [closeModal, closePreview, closeToPath]);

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
            navigationCharacters={orderedCharacters}
            favorite={favorite}
            onToggleFavorite={toggleFavorite}
            onVersionChange={changeVersion}
            availableVersions={availableVersions}
            onNavigate={navigateToCharacter}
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
