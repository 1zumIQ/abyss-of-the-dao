import type {
  ModalRouteResolver,
  ScopedModalRouteTarget,
} from '@/modules/catalog/modal/contracts';
import { cleanModalRoutePath } from '@/modules/catalog/modal/contracts';
import { parseCanonicalModalRoute } from '@/modules/catalog/modal/routes';

export const resolveChangelogModalRoute: ModalRouteResolver = (
  path,
): ScopedModalRouteTarget => {
  const route = parseCanonicalModalRoute(path);
  if (!route) return { href: cleanModalRoutePath(path) as import('next').Route };

  return {
    href: route.kind === 'character'
      ? `/changelog/(..)${route.version}/characters/${route.name}${route.hash}` as import('next').Route
      : `/changelog/(..)${route.version}/lore/${route.category}/${route.entry}${route.hash}` as import('next').Route,
    displayPath: route.displayPath,
  };
};
