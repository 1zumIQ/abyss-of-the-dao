import { isWorkshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';
import { cleanModalRoutePath, parseModalRoutePath } from '@/features/modal/navigation/route-path';
import { type ModalRouteResolver } from '@/features/modal/navigation/route-types';
import { parseCanonicalModalRoute, rootModalSlotPath } from "./canonical-modal-route";

// Every source uses the same modal projection; the address bar keeps the public detail URL.
export const resolveRootSlotModalRoute: ModalRouteResolver = (path) => {
  const { pathname, hash } = parseModalRoutePath(path);
  // A Workshop detail carries no display query state; its slot mirrors the path.
  if (isWorkshopEntryPath(pathname)) {
    return {
      href: `/modal${pathname}` as import('next').Route,
      displayPath: `${pathname}${hash}` as import('next').Route,
    };
  }
  const route = parseCanonicalModalRoute(path);
  if (!route) return { href: cleanModalRoutePath(path) as import('next').Route };
  const { search } = parseModalRoutePath(route.displayPath);

  return {
    href: rootModalSlotPath(route, search ? `?${search}` : ''),
    displayPath: route.displayPath,
  };
};
