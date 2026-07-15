import { cleanModalRoutePath } from '@/modules/catalog/modal/routes';

const MODAL_NAVIGATION_DEPTH_STORAGE_KEY = 'daoyuan_modal_navigation_depth';
const MODAL_NAVIGATION_SESSION_STORAGE_KEY = 'daoyuan_modal_navigation_session';
const MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY = 'daoyuan_modal_navigation_pending_path';
const MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY = 'daoyuan_modal_navigation_pending_at';
const MODAL_CLOSE_TO_PATH_STORAGE_KEY = 'daoyuan_modal_close_to_path';
const MODAL_NAVIGATION_PENDING_STALE_MS = 10_000;

export const MODAL_ROUTE_NAVIGATION_OPTIONS = { scroll: false } as const;

export type ModalNavigationSession = {
  currentPath: string;
  pathStack: string[];
};

export function normalizeModalNavigationDepth(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.trunc(value);
}

export function getCurrentModalRoutePath(): string {
  if (typeof window === 'undefined') return '';
  return cleanModalRoutePath(`${window.location.pathname}${window.location.search}`);
}

function cleanOptionalModalRoutePath(path: string | null | undefined): string | undefined {
  return path ? cleanModalRoutePath(path) : undefined;
}

export function buildActiveModalRoutePathSet(...paths: Array<string | null | undefined>): Set<string> {
  return new Set(paths.map(cleanOptionalModalRoutePath).filter((path): path is string => Boolean(path)));
}

export function modalRoutePathSetHas(paths: ReadonlySet<string>, path: string | null | undefined): boolean {
  const cleanPath = cleanOptionalModalRoutePath(path);
  return Boolean(cleanPath && paths.has(cleanPath));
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

export function readModalNavigationState(): { depth: number; session: ModalNavigationSession | null } {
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

export function readModalNavigationPendingPath(): string | null {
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

export function isModalNavigationPendingStale(): boolean {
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

export function clearModalNavigationPendingPath() {
  if (typeof window === 'undefined') return;

  try {
    window.sessionStorage.removeItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY);
    window.sessionStorage.removeItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY);
  } catch {
    // Session storage can be unavailable in private or constrained browser contexts.
  }
}

export function clearModalNavigationState() {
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

export function writeModalNavigationState(depth: number, session?: ModalNavigationSession, pendingPath?: string) {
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

export function readModalCloseToPath(): import('next').Route | undefined {
  if (typeof window === 'undefined') return undefined;

  try {
    const value = window.sessionStorage.getItem(MODAL_CLOSE_TO_PATH_STORAGE_KEY);
    return value?.startsWith('/') ? (value as import('next').Route) : undefined;
  } catch {
    return undefined;
  }
}

export function writeModalCloseToPath(path: import('next').Route | undefined) {
  if (typeof window === 'undefined' || !path) return;

  try {
    window.sessionStorage.setItem(MODAL_CLOSE_TO_PATH_STORAGE_KEY, path);
  } catch {
    // Session storage can be unavailable in private or constrained browser contexts.
  }
}

export function clearModalCloseToPath() {
  if (typeof window === 'undefined') return;

  try {
    window.sessionStorage.removeItem(MODAL_CLOSE_TO_PATH_STORAGE_KEY);
  } catch {
    // Session storage can be unavailable in private or constrained browser contexts.
  }
}

export function reconcileStaleModalNavigationPendingState(): number {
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

export function buildNextModalNavigationSession(nextPath: string): ModalNavigationSession {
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

export function buildPreviousModalNavigationSession(): ModalNavigationSession {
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
