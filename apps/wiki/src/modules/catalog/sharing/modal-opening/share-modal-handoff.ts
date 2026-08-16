import {
  decodeInternalRoutePath,
  internalRoutePathStorageCodec,
} from '@/modules/catalog/modal/contracts';
import { SHARE_MODAL_PENDING_TARGET_STORAGE_KEY } from '@/modules/catalog/sharing/domain';

export { SHARE_MODAL_PENDING_TARGET_STORAGE_KEY } from '@/modules/catalog/sharing/domain';

export function isShareEntryPath(pathname: string): boolean {
  return pathname === '/share' || pathname.startsWith('/share/');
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

export function queueShareModalPendingTarget(path: string) {
  writeShareModalPendingTarget(path);
}

export function consumeShareModalPendingTarget(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const target = window.sessionStorage.getItem(SHARE_MODAL_PENDING_TARGET_STORAGE_KEY);
  window.sessionStorage.removeItem(SHARE_MODAL_PENDING_TARGET_STORAGE_KEY);
  if (target === null) return undefined;
  const decoded = internalRoutePathStorageCodec.safeDecodeJsonOrLegacyScalar(target);
  return decoded.success ? decoded.data.data : undefined;
}
