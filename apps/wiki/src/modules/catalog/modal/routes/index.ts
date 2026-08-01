import type {
  ModalRoutePrefetchTarget,
  RouteModalTarget,
  ScopedModalRouteTarget,
} from '@/modules/catalog/modal/contracts';
import { isRootModalSlotPath } from './canonical-modal-route';
import {
  cleanModalRoutePath,
  parseModalRoutePath,
  resolveModalRoute,
} from '@/modules/catalog/modal/contracts';
import { characterPath } from '@daoyuan/catalog/character/routes';
import { loreEntryPath } from '@daoyuan/catalog/lore/routes';

export {
  buildModalRoutePushPath,
  cleanModalRoutePath,
  resolveModalRoute,
} from '@/modules/catalog/modal/contracts';
export {
  isRootModalSlotPath,
  parseCanonicalModalRoute,
  rootModalSlotPath,
  type CanonicalModalRoute,
} from './canonical-modal-route';

function encodeRouteKeyPart(value: string): string {
  return encodeURIComponent(value);
}

export function routeModalTargetPath(target: RouteModalTarget): import('next').Route {
  return target.kind === 'character'
    ? characterPath(target.version, target.name) as import('next').Route
    : loreEntryPath(target.version, target.entry) as import('next').Route;
}

export function routeModalTargetKey(target: RouteModalTarget): string {
  return target.kind === 'character'
    ? `character:${target.version}:${encodeRouteKeyPart(target.name)}`
    : `lore:${target.version}:${target.entry.id}`;
}

export function routeModalTargetLabel(target: RouteModalTarget): string {
  return target.kind === 'character' ? '正在打开人物详情' : '正在打开设定词条';
}

export function resolveModalTarget(target: RouteModalTarget): ScopedModalRouteTarget {
  return resolveModalRoute(routeModalTargetPath(target));
}

export function resolveModalRoutePrefetchTarget(path: string): ModalRoutePrefetchTarget {
  const { pathname, search } = parseModalRoutePath(path);
  if (isRootModalSlotPath(pathname)) {
    // Source adapters own background query policy. Once they produce a hidden
    // modal href, Modal only strips display hash state before RSC prefetching.
    const href = `${pathname}${search ? `?${search}` : ''}` as import('next').Route;
    return { href, dedupeKey: href };
  }
  return { href: pathname as import('next').Route, dedupeKey: pathname };
}

function currentCleanModalPath(): string {
  return cleanModalRoutePath(`${window.location.pathname}${window.location.search}${window.location.hash}`);
}

function replaceModalDisplayUrl(displayPath: import('next').Route) {
  // The hidden `/modal/**` route remains the router's source of truth. This is
  // only a canonical address-bar projection, so it must not notify framework
  // history patches and advance their route-cache commit state.
  History.prototype.replaceState.call(
    window.history,
    window.history.state,
    '',
    displayPath,
  );
}

export function scheduleModalDisplayPath(
  displayPath: import('next').Route | undefined,
  activePath?: import('next').Route,
) {
  if (typeof window === 'undefined' || !displayPath) return;

  const scheduledFromPath = currentCleanModalPath();
  const cleanDisplayPath = cleanModalRoutePath(displayPath);
  const expectedActivePath = activePath ? cleanModalRoutePath(activePath) : undefined;
  const scheduleNext = (callback: () => void) => {
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(callback);
      return;
    }
    window.setTimeout(callback, 16);
  };
  const replacePath = (attempt = 0) => {
    const currentPath = currentCleanModalPath();
    if (currentPath === cleanDisplayPath || currentPath === expectedActivePath) {
      replaceModalDisplayUrl(displayPath);
      return;
    }
    if (expectedActivePath && currentPath === scheduledFromPath && attempt < 30) {
      scheduleNext(() => replacePath(attempt + 1));
      return;
    }
    if (!expectedActivePath && currentPath === scheduledFromPath) {
      replaceModalDisplayUrl(displayPath);
      return;
    }
    if (expectedActivePath && currentPath === scheduledFromPath) {
      replaceModalDisplayUrl(displayPath);
    }
  };
  scheduleNext(() => replacePath());
}
