import {
  internalRoutePathSchema,
  internalRoutePathStorageCodec,
  isSameModalRoute,
  modalRoutePathSetHas,
  parseModalRoutePath,
} from '@/features/modal/navigation/route-path';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

const MODAL_NAVIGATION_DEPTH_STORAGE_KEY = 'daoyuan_modal_navigation_depth';
const MODAL_NAVIGATION_SESSION_STORAGE_KEY = 'daoyuan_modal_navigation_session';
const MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY = 'daoyuan_modal_navigation_pending_path';
const MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY = 'daoyuan_modal_navigation_pending_at';
const MODAL_CLOSE_TO_PATH_STORAGE_KEY = 'daoyuan_modal_close_to_path';
const MODAL_NAVIGATION_HISTORY_KEY = 'daoyuanModalNavigation';
const MODAL_NAVIGATION_PENDING_STALE_MS = 10_000;

export const MODAL_NAVIGATION_SESSION_SCHEMA_VERSION = 2 as const;
const MODAL_NAVIGATION_SCALAR_STORAGE_SCHEMA_VERSION = 1 as const;

const nextRoutePathSchema = z.custom<import('next').Route>(
  (value) => internalRoutePathSchema.safeParse(value).success,
);
const nonNegativeSafeIntegerSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const storedNonNegativeSafeIntegerSchema = z.string()
  .regex(/^(?:0|[1-9]\d*)$/u)
  .transform(Number)
  .pipe(nonNegativeSafeIntegerSchema);
const legacyNonNegativeSafeIntegerStorageSchema = z.union([
  storedNonNegativeSafeIntegerSchema,
  nonNegativeSafeIntegerSchema,
]).transform((data) => ({ schemaVersion: 0 as const, data }));
const nonNegativeSafeIntegerStorageCodec = createVersionedEnvelopeCodec({
  schemaVersion: MODAL_NAVIGATION_SCALAR_STORAGE_SCHEMA_VERSION,
  dataSchema: nonNegativeSafeIntegerSchema,
  persistedSchema: z.union([
    createEnvelopeSchema(MODAL_NAVIGATION_SCALAR_STORAGE_SCHEMA_VERSION, nonNegativeSafeIntegerSchema),
    legacyNonNegativeSafeIntegerStorageSchema,
  ]),
  migrate: (persisted) => persisted.data,
});

const modalNavigationSessionDataSchema = z.object({
  currentPath: internalRoutePathSchema,
  pathStack: z.array(internalRoutePathSchema).min(1),
});

const legacyPathStackSchema = z.unknown().transform((value) => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const parsed = internalRoutePathSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
});

const legacyModalNavigationSessionFields = {
  currentPath: internalRoutePathSchema,
  pathStack: legacyPathStackSchema.optional().default([]),
};

const legacyV1ModalNavigationSessionSchema = z.object({
  schemaVersion: z.literal(1),
  ...legacyModalNavigationSessionFields,
});

const unversionedModalNavigationSessionSchema = z.object({
  schemaVersion: z.never().optional(),
  data: z.never().optional(),
  ...legacyModalNavigationSessionFields,
});

const currentModalNavigationSessionSchema = createEnvelopeSchema(
  MODAL_NAVIGATION_SESSION_SCHEMA_VERSION,
  modalNavigationSessionDataSchema,
);

const modalNavigationSessionCodec = createVersionedEnvelopeCodec({
  schemaVersion: MODAL_NAVIGATION_SESSION_SCHEMA_VERSION,
  dataSchema: modalNavigationSessionDataSchema,
  persistedSchema: z.union([
    currentModalNavigationSessionSchema,
    legacyV1ModalNavigationSessionSchema,
    unversionedModalNavigationSessionSchema,
    internalRoutePathSchema,
  ]),
  migrate: (persisted) => {
    if (typeof persisted === 'string') {
      return { currentPath: persisted, pathStack: [persisted] };
    }
    return {
      currentPath: persisted.currentPath,
      pathStack: persisted.pathStack.length > 0
        ? persisted.pathStack
        : [persisted.currentPath],
    };
  },
});

export type ModalNavigationSession = z.output<typeof modalNavigationSessionDataSchema>;

/** The open modal's route, without the query and fragment that only select its view. */
export function getCurrentModalRoutePath(): string {
  return typeof window === 'undefined' ? '' : window.location.pathname;
}

function parseModalNavigationSession(value: string | null): {
  session: ModalNavigationSession;
  needsMigration: boolean;
} | null {
  if (!value) return null;

  const decoded = modalNavigationSessionCodec.safeDecodeJsonOrLegacyScalar(value);
  if (!decoded.success) return null;
  return {
    session: decoded.data.data,
    needsMigration: value !== modalNavigationSessionCodec.encodeJson(decoded.data.data),
  };
}

function persistNormalizedHistoryValue(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Valid stored history remains usable when lazy normalization cannot persist.
  } catch {}
}

export function readModalNavigationState(): { depth: number; session: ModalNavigationSession | null } {
  if (typeof window === 'undefined') return { depth: 0, session: null };

  try {
    const storedDepth = window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY);
    const storedSession = window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY);
    const parsedDepth = storedDepth
      ? nonNegativeSafeIntegerStorageCodec.safeDecodeJsonOrLegacyScalar(storedDepth)
      : null;
    if (storedDepth && parsedDepth?.success) {
      const normalizedDepth = nonNegativeSafeIntegerStorageCodec.encodeJson(parsedDepth.data.data);
      if (storedDepth !== normalizedDepth) {
        persistNormalizedHistoryValue(MODAL_NAVIGATION_DEPTH_STORAGE_KEY, normalizedDepth);
      }
    }
    const parsedSession = parseModalNavigationSession(storedSession);
    if (parsedSession?.needsMigration) {
      persistNormalizedHistoryValue(
        MODAL_NAVIGATION_SESSION_STORAGE_KEY,
        modalNavigationSessionCodec.encodeJson(parsedSession.session),
      );
    }
    return {
      depth: parsedDepth?.success ? parsedDepth.data.data : 0,
      session: parsedSession?.session ?? null,
    };
  } catch {
    return { depth: 0, session: null };
  }
}

export function modalNavigationHistoryState(displayPath: string) {
  const { session } = readModalNavigationState();
  return session && isSameModalRoute(session.currentPath, displayPath)
    ? { [MODAL_NAVIGATION_HISTORY_KEY]: modalNavigationSessionCodec.encode(session) }
    : {};
}

function readModalNavigationHistoryState() {
  const state: unknown = window.history.state;
  if (!state || typeof state !== 'object') return null;
  const decoded = modalNavigationSessionCodec.safeDecode(Reflect.get(state, MODAL_NAVIGATION_HISTORY_KEY));
  if (!decoded.success) return null;
  const session = decoded.data.data;
  return { depth: session.pathStack.length - 1, session };
}

export function readModalNavigationPendingPath(): string | null {
  if (typeof window === 'undefined') return null;

  try {
    const raw = window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY);
    if (raw === null) return null;
    const parsed = internalRoutePathStorageCodec.safeDecodeJsonOrLegacyScalar(raw);
    if (!parsed.success) return null;
    const normalizedPath = internalRoutePathStorageCodec.encodeJson(parsed.data.data);
    if (raw !== normalizedPath) {
      persistNormalizedHistoryValue(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY, normalizedPath);
    }
    return parsed.data.data;
  } catch {
    // Refused session storage holds no navigation state.
    return null;
  }
}

function readModalNavigationPendingAt(): number | null {
  if (typeof window === 'undefined') return null;

  try {
    const value = window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY);
    if (!value) return null;
    const timestamp = nonNegativeSafeIntegerStorageCodec.safeDecodeJsonOrLegacyScalar(value);
    if (!timestamp.success) return null;
    const normalizedTimestamp = nonNegativeSafeIntegerStorageCodec.encodeJson(timestamp.data.data);
    if (value !== normalizedTimestamp) {
      persistNormalizedHistoryValue(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY, normalizedTimestamp);
    }
    return timestamp.data.data;
  } catch {
    // Refused session storage holds no navigation state.
    return null;
  }
}

/** Whether the pending navigation was written too long before `now`, the wall clock in milliseconds. */
export function isModalNavigationPendingStale(now: number = Date.now()): boolean {
  const pendingAt = readModalNavigationPendingAt();
  if (pendingAt === null) return true;
  return now - pendingAt > MODAL_NAVIGATION_PENDING_STALE_MS;
}

function writeModalNavigationPendingPath(pendingPath: string) {
  if (typeof window === 'undefined') return;

  try {
    const parsedPath = internalRoutePathSchema.safeParse(pendingPath);
    const parsedTimestamp = nonNegativeSafeIntegerSchema.safeParse(Date.now());
    if (!parsedPath.success || !parsedTimestamp.success) {
      clearModalNavigationPendingPath();
      return;
    }
    window.sessionStorage.setItem(
      MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY,
      internalRoutePathStorageCodec.encodeJson(parsedPath.data),
    );
    window.sessionStorage.setItem(
      MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY,
      nonNegativeSafeIntegerStorageCodec.encodeJson(parsedTimestamp.data),
    );
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Session storage can be unavailable in private or constrained browser contexts.
  } catch {}
}

function clearModalNavigationPendingPath() {
  if (typeof window === 'undefined') return;

  try {
    window.sessionStorage.removeItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY);
    window.sessionStorage.removeItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY);
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Session storage can be unavailable in private or constrained browser contexts.
  } catch {}
}

function clearModalNavigationState() {
  if (typeof window === 'undefined') return;

  try {
    window.sessionStorage.removeItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY);
    window.sessionStorage.removeItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY);
    window.sessionStorage.removeItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY);
    window.sessionStorage.removeItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY);
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Session storage can be unavailable in private or constrained browser contexts.
  } catch {}
}

export function writeModalNavigationState(depth: number, session?: ModalNavigationSession, pendingPath?: string) {
  if (typeof window === 'undefined') return;

  try {
    if (session && (depth > 0 || typeof pendingPath === 'string')) {
      const parsedDepth = nonNegativeSafeIntegerSchema.safeParse(depth);
      if (!parsedDepth.success) {
        clearModalNavigationState();
        return;
      }
      window.sessionStorage.setItem(
        MODAL_NAVIGATION_DEPTH_STORAGE_KEY,
        nonNegativeSafeIntegerStorageCodec.encodeJson(parsedDepth.data),
      );
      window.sessionStorage.setItem(
        MODAL_NAVIGATION_SESSION_STORAGE_KEY,
        modalNavigationSessionCodec.encodeJson(session),
      );
      if (typeof pendingPath === 'string') {
        writeModalNavigationPendingPath(pendingPath);
      } else {
        clearModalNavigationPendingPath();
      }
      return;
    }
    clearModalNavigationState();
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Session storage can be unavailable in private or constrained browser contexts.
  } catch {}
}

/**
 * The query a linked navigation asked a Modal to open with, until the Modal
 * settles it. An embed's router address leaves it out, so the browser's
 * address cannot tell. Undefined when no such navigation is arriving here.
 */
export function requestedModalSearch(displayPath: string): string | undefined {
  const pendingPath = readModalNavigationPendingPath();
  return pendingPath !== null
    && isSameModalRoute(pendingPath, displayPath)
    && !isModalNavigationPendingStale()
    && readModalNavigationState().session?.currentPath === pendingPath
    ? parseModalRoutePath(pendingPath).search
    : undefined;
}

export function readModalCloseToPath(): import('next').Route | undefined {
  if (typeof window === 'undefined') return undefined;

  try {
    const raw = window.sessionStorage.getItem(MODAL_CLOSE_TO_PATH_STORAGE_KEY);
    if (raw === null) return undefined;
    const value = internalRoutePathStorageCodec.safeDecodeJsonOrLegacyScalar(raw);
    if (!value.success) return undefined;
    const normalizedPath = internalRoutePathStorageCodec.encodeJson(value.data.data);
    if (raw !== normalizedPath) {
      persistNormalizedHistoryValue(MODAL_CLOSE_TO_PATH_STORAGE_KEY, normalizedPath);
    }
    return value.data.data as import('next').Route;
  } catch {
    // Refused session storage holds no navigation state.
    return undefined;
  }
}

export function writeModalCloseToPath(path: import('next').Route | undefined) {
  if (typeof window === 'undefined' || !path) return;

  try {
    const parsedPath = nextRoutePathSchema.safeParse(path);
    if (!parsedPath.success) return;
    window.sessionStorage.setItem(
      MODAL_CLOSE_TO_PATH_STORAGE_KEY,
      internalRoutePathStorageCodec.encodeJson(parsedPath.data),
    );
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Session storage can be unavailable in private or constrained browser contexts.
  } catch {}
}

export function clearModalCloseToPath() {
  if (typeof window === 'undefined') return;

  try {
    window.sessionStorage.removeItem(MODAL_CLOSE_TO_PATH_STORAGE_KEY);
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Session storage can be unavailable in private or constrained browser contexts.
  } catch {}
}

/** A slow route can commit at its slot address before the public detail address is projected. */
export function reconcileStaleModalNavigationPendingState(
  activeRoutePaths: ReadonlySet<string>,
  session: ModalNavigationSession | null,
): number {
  if (session) {
    for (let depth = session.pathStack.length - 1; depth > 0; depth--) {
      const path = session.pathStack[depth];
      if (!modalRoutePathSetHas(activeRoutePaths, path)) continue;
      writeModalNavigationState(depth, { currentPath: path, pathStack: session.pathStack.slice(0, depth + 1) });
      return depth;
    }
  }
  clearModalNavigationState();
  return 0;
}

/** Accept a linked push or restore a traversed entry using the same route identities. */
export function restoreModalNavigationDepth(activeRoutePaths: ReadonlySet<string>): number {
  const pendingPath = readModalNavigationPendingPath();
  const historyState = pendingPath ? null : readModalNavigationHistoryState();
  const { depth, session } = historyState && modalRoutePathSetHas(activeRoutePaths, historyState.session.currentPath)
    ? historyState
    : readModalNavigationState();

  if (pendingPath && isModalNavigationPendingStale()) {
    return reconcileStaleModalNavigationPendingState(activeRoutePaths, session);
  }
  if (depth > 0 && session && modalRoutePathSetHas(activeRoutePaths, session.currentPath)) {
    if (pendingPath && modalRoutePathSetHas(activeRoutePaths, pendingPath)) {
      clearModalNavigationPendingPath();
      return depth;
    }
    if (!pendingPath && session.pathStack.length === depth + 1
      && modalRoutePathSetHas(activeRoutePaths, session.pathStack.at(-1))) {
      writeModalNavigationState(depth, session);
      return depth;
    }
  }
  clearModalNavigationState();
  return 0;
}

export function buildNextModalNavigationSession(nextPath: string): ModalNavigationSession {
  const currentPath = getCurrentModalRoutePath();
  const { session } = readModalNavigationState();
  const pathStack = session && isSameModalRoute(session.currentPath, currentPath)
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
  if (!session) return { currentPath, pathStack: [currentPath] };

  const pathStack = session.pathStack.length > 1 ? session.pathStack.slice(0, -1) : session.pathStack;
  const previousPath = pathStack.length > 1 || isSameModalRoute(session.currentPath, currentPath)
    ? pathStack.at(-1)!
    : currentPath;
  return { currentPath: previousPath, pathStack };
}
