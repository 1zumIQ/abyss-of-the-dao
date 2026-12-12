import { cleanModalRoutePath } from '@/features/modal/navigation/route-path';
import { internalRoutePathSchema, internalRoutePathStorageCodec } from '@/features/modal/navigation/route-path';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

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
const legacyNonNegativeSafeIntegerStorageSchema = storedNonNegativeSafeIntegerSchema
  .transform((data) => ({ schemaVersion: 0 as const, data }));
const legacyJsonNonNegativeSafeIntegerStorageSchema = nonNegativeSafeIntegerSchema
  .transform((data) => ({ schemaVersion: 0 as const, data }));
const nonNegativeSafeIntegerStorageCodec = createVersionedEnvelopeCodec({
  schemaVersion: MODAL_NAVIGATION_SCALAR_STORAGE_SCHEMA_VERSION,
  dataSchema: nonNegativeSafeIntegerSchema,
  persistedSchema: z.union([
    createEnvelopeSchema(MODAL_NAVIGATION_SCALAR_STORAGE_SCHEMA_VERSION, nonNegativeSafeIntegerSchema),
    legacyNonNegativeSafeIntegerStorageSchema,
    legacyJsonNonNegativeSafeIntegerStorageSchema,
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
      depth: parsedDepth?.success ? normalizeModalNavigationDepth(parsedDepth.data.data) : 0,
      session: parsedSession?.session ?? null,
    };
  } catch {
    return { depth: 0, session: null };
  }
}

export function modalNavigationHistoryState(displayPath: string) {
  const { session } = readModalNavigationState();
  return session && cleanModalRoutePath(session.currentPath) === cleanModalRoutePath(displayPath)
    ? { [MODAL_NAVIGATION_HISTORY_KEY]: modalNavigationSessionCodec.encode(session) }
    : {};
}

export function readModalNavigationHistoryState() {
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

export function clearModalNavigationPendingPath() {
  if (typeof window === 'undefined') return;

  try {
    window.sessionStorage.removeItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY);
    window.sessionStorage.removeItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY);
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Session storage can be unavailable in private or constrained browser contexts.
  } catch {}
}

export function clearModalNavigationState() {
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
    const normalizedDepth = normalizeModalNavigationDepth(depth);
    if (session && (normalizedDepth > 0 || typeof pendingPath === 'string')) {
      const parsedDepth = nonNegativeSafeIntegerSchema.safeParse(normalizedDepth);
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
