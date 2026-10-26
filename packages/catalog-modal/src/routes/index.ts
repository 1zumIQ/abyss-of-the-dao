import { isRootModalSlotPath } from './canonical-modal-route';
import {
  cleanModalRoutePath,
  parseModalRoutePath,
} from '@daoyuan/catalog-modal/contracts';

export {
  cleanModalRoutePath,
  resolveModalRoute,
} from '@daoyuan/catalog-modal/contracts';
export {
  isRootModalSlotPath,
  parseCanonicalModalRoute,
  rootModalSlotPath,
} from './canonical-modal-route';
export {
  resolveInterceptedModalRoute,
  resolveRootSlotModalRoute,
} from './source-resolvers';

export function resolveModalRoutePrefetchHref(path: string): import('next').Route {
  const { pathname, search } = parseModalRoutePath(path);
  if (isRootModalSlotPath(pathname)) {
    // Source adapters own background query policy. Once they produce a hidden
    // modal href, Modal only strips display hash state before RSC prefetching.
    return `${pathname}${search ? `?${search}` : ''}` as import('next').Route;
  }
  return pathname as import('next').Route;
}

function currentCleanModalPath(): string {
  return cleanModalRoutePath(`${window.location.pathname}${window.location.search}${window.location.hash}`);
}

function replaceModalHistoryUrl(path: import('next').Route) {
  History.prototype.replaceState.call(
    window.history,
    window.history.state,
    '',
    path,
  );
}

export function restoreModalRouterHistoryPath(routerPath: import('next').Route) {
  if (typeof window === 'undefined') return;
  if (currentCleanModalPath() === cleanModalRoutePath(routerPath)) return;

  // A route modal projects its canonical detail URL into the address bar while
  // the framework still owns a hidden `/modal/**` route. Before adding another
  // modal entry, restore that router URL on the current history entry. vinext
  // otherwise restores the canonical standalone page on Back instead of the
  // previous parallel-slot modal. Bypass framework history patches because the
  // active route and its cache identity are intentionally unchanged.
  replaceModalHistoryUrl(routerPath);
}

export function scheduleModalDisplayPath(
  displayPath: import('next').Route | undefined,
  activePath?: import('next').Route,
) {
  if (typeof window === 'undefined' || !displayPath) return;

  const scheduledFromPath = currentCleanModalPath();
  const cleanDisplayPath = cleanModalRoutePath(displayPath);
  const expectedActivePath = activePath ? cleanModalRoutePath(activePath) : undefined;
  let cancelled = false;
  let cancelScheduled: (() => void) | undefined;
  const scheduleNext = (callback: () => void) => {
    if (typeof window.requestAnimationFrame === 'function') {
      const frame = window.requestAnimationFrame(callback);
      cancelScheduled = () => window.cancelAnimationFrame(frame);
      return;
    }
    const timeout = window.setTimeout(callback, 16);
    cancelScheduled = () => window.clearTimeout(timeout);
  };
  const replacePath = (attempt = 0) => {
    if (cancelled) return;
    const currentPath = currentCleanModalPath();
    if (currentPath === cleanDisplayPath || currentPath === expectedActivePath) {
      replaceModalHistoryUrl(displayPath);
      return;
    }
    if (expectedActivePath && currentPath === scheduledFromPath && attempt < 30) {
      scheduleNext(() => replacePath(attempt + 1));
      return;
    }
    if (!expectedActivePath && currentPath === scheduledFromPath) {
      replaceModalHistoryUrl(displayPath);
      return;
    }
    if (expectedActivePath && currentPath === scheduledFromPath) {
      replaceModalHistoryUrl(displayPath);
    }
  };
  scheduleNext(() => replacePath());

  return () => {
    cancelled = true;
    cancelScheduled?.();
  };
}
