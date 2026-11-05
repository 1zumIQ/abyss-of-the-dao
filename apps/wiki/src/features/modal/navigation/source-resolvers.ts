import { cleanModalRoutePath, parseModalRoutePath } from '@/features/modal/navigation/route-path';
import { type ModalRouteResolver } from '@/features/modal/navigation/route-types';
import { parseCanonicalModalRoute, rootModalSlotPath } from "./canonical-modal-route";

// Every source uses the same modal projection; the address bar keeps the public detail URL.
export const resolveRootSlotModalRoute: ModalRouteResolver = (path) => {
  const route = parseCanonicalModalRoute(path);
  if (!route) return { href: cleanModalRoutePath(path) as import('next').Route };
  const { search } = parseModalRoutePath(route.displayPath);

  return {
    href: rootModalSlotPath(route, search ? `?${search}` : ''),
    displayPath: route.displayPath,
  };
};
