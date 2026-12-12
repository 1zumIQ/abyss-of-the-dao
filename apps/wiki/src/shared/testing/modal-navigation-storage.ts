/**
 * Test access to the modal navigation session that `modal-history` persists in
 * sessionStorage. The key names are a persisted browser contract: a reload in
 * the middle of linked modal navigation reads them back.
 */
export const MODAL_NAVIGATION_DEPTH_STORAGE_KEY = 'daoyuan_modal_navigation_depth';
export const MODAL_NAVIGATION_SESSION_STORAGE_KEY = 'daoyuan_modal_navigation_session';
export const MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY = 'daoyuan_modal_navigation_pending_path';
export const MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY = 'daoyuan_modal_navigation_pending_at';

/** Reads a stored scalar from either the versioned envelope or a legacy bare value. */
export function readStoredScalar(key: string): string | null {
  const raw = window.sessionStorage.getItem(key);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      typeof parsed === 'object'
      && parsed !== null
      && 'data' in parsed
      && (typeof parsed.data === 'string' || typeof parsed.data === 'number')
    ) {
      return String(parsed.data);
    }
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Legacy scalar fixture.
  } catch {}
  return raw;
}

export function readModalNavigationSessionPath(): string | null {
  const stored = window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY);
  if (!stored) return null;
  try {
    const parsed = JSON.parse(stored) as {
      currentPath?: unknown;
      data?: { currentPath?: unknown };
    };
    if (typeof parsed.data?.currentPath === 'string') return parsed.data.currentPath;
    return typeof parsed.currentPath === 'string' ? parsed.currentPath : stored;
  } catch {
    return stored;
  }
}

export function setModalNavigationPending(path: string, ageMs = 0): void {
  window.sessionStorage.setItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY, path);
  window.sessionStorage.setItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY, String(Date.now() - ageMs));
}

/** Pins `history.length` and returns a restore function. */
export function mockHistoryLength(length: number): () => void {
  const ownDescriptor = Object.getOwnPropertyDescriptor(window.history, 'length');
  Object.defineProperty(window.history, 'length', {
    configurable: true,
    get: () => length,
  });

  return () => {
    if (ownDescriptor) {
      Object.defineProperty(window.history, 'length', ownDescriptor);
      return;
    }
    Reflect.deleteProperty(window.history, 'length');
  };
}
