import type {
  ModalRouteResolver,
  ScopedModalRouteTarget,
} from '@/modules/catalog/modal/contracts';
import { cleanModalRoutePath } from '@/modules/catalog/modal/contracts';
import { parseCanonicalModalRoute, rootModalSlotPath } from '@/modules/catalog/modal/routes';

// Changelog modals open through the same root @modal slot route as the gallery
// (`/modal/...`): the `/changelog/(..)...` interception is not rendered by every
// runtime, while the root slot path works on both Next.js and vinext.
export const resolveChangelogModalRoute: ModalRouteResolver = (
  path,
): ScopedModalRouteTarget => {
  const route = parseCanonicalModalRoute(path);
  if (!route) return { href: cleanModalRoutePath(path) as import('next').Route };

  return {
    href: rootModalSlotPath(route),
    displayPath: route.displayPath,
  };
};
