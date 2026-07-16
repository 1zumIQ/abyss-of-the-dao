const SHARE_MODAL_PENDING_TARGET_STORAGE_KEY = 'daoyuan_share_modal_pending_target';

export function isShareEntryPath(pathname: string): boolean {
  return pathname === '/share' || pathname.startsWith('/share/');
}

export function writeShareModalPendingTarget(path: string) {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(SHARE_MODAL_PENDING_TARGET_STORAGE_KEY, path);
}

export function queueShareModalPendingTarget(path: string) {
  writeShareModalPendingTarget(path);
}

export function consumeShareModalPendingTarget(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const target = window.sessionStorage.getItem(SHARE_MODAL_PENDING_TARGET_STORAGE_KEY);
  window.sessionStorage.removeItem(SHARE_MODAL_PENDING_TARGET_STORAGE_KEY);
  return target && target.startsWith('/') ? target : undefined;
}
