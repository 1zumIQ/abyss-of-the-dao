import { cleanModalRoutePath } from '@/features/modal/navigation/route-path';
import { type ModalRouteResolver } from '@/features/modal/navigation/route-types';
import { parseCanonicalModalRoute, rootModalSlotPath } from "./canonical-modal-route";

// Sources inside the intercepting route tree open the canonical path itself; its
// `(.)` interception renders the modal at the path the address bar shows.
export const resolveInterceptedModalRoute: ModalRouteResolver = (path) => {
  const route = parseCanonicalModalRoute(path);
  if (!route) return { href: cleanModalRoutePath(path) as import('next').Route };

  return {
    href: route.displayPath,
    displayPath: route.displayPath,
  };
};

// Other sources open through the shared route-modal slot (`/modal/...`): an
// interception such as `/changelog/(..)...` is not rendered by every runtime,
// while the shared slot path works on both Next.js and vinext.
export const resolveRootSlotModalRoute: ModalRouteResolver = (path) => {
  const route = parseCanonicalModalRoute(path);
  if (!route) return { href: cleanModalRoutePath(path) as import('next').Route };

  return {
    href: rootModalSlotPath(route),
    displayPath: route.displayPath,
  };
};
