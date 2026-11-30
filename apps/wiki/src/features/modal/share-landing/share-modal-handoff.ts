import { decodeInternalRoutePath, internalRoutePathStorageCodec } from '@/features/modal/navigation/route-path';
import { publicPathname } from '@daoyuan/i18n/routing';
import { SHARE_MODAL_PENDING_TARGET_STORAGE_KEY } from '@daoyuan/sharing/domain';

/** Whether an address, unprefixed or at a locale (`/zh/share/...`), is a share landing. */
export function isShareEntryPath(pathname: string): boolean {
  const route = publicPathname(pathname);
  return route === '/share' || route.startsWith('/share/');
}

export function writeShareModalPendingTarget(path: string) {
  if (typeof window === 'undefined') return;
  const target = decodeInternalRoutePath(path);
  if (target) {
    window.sessionStorage.setItem(
      SHARE_MODAL_PENDING_TARGET_STORAGE_KEY,
      internalRoutePathStorageCodec.encodeJson(target),
    );
  } else {
    window.sessionStorage.removeItem(SHARE_MODAL_PENDING_TARGET_STORAGE_KEY);
  }
}

export function consumeShareModalPendingTarget(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const target = window.sessionStorage.getItem(SHARE_MODAL_PENDING_TARGET_STORAGE_KEY);
  window.sessionStorage.removeItem(SHARE_MODAL_PENDING_TARGET_STORAGE_KEY);
  if (target === null) return undefined;
  const decoded = internalRoutePathStorageCodec.safeDecodeJsonOrLegacyScalar(target);
  return decoded.success ? decoded.data.data : undefined;
}
