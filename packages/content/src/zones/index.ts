/**
 * The zone URL space of the main origin: the path prefixes that the zones
 * other than the Wiki own there. A zone's pages and APIs live under its base
 * path and its built assets under its asset prefix; each owns those paths
 * and every path below them. The Wiki serves every other path, except
 * `/api/notifications`, which the Notification Worker owns
 * (`NOTIFICATION_PATHS` in `@daoyuan/notifications/contracts`), and `/api/og`,
 * which the OG Worker owns (`parseOgImagePath` in `@daoyuan/sharing/domain`). On the
 * Cloudflare edge, Workshop's Worker routes (`<host>/workshop*`) claim every
 * path that begins with its base path, so no Wiki route may begin with it.
 *
 * Dependency-free, so a request proxy and browser code can import it alone.
 * Configuration that its framework or platform reads as a literal keeps its
 * copy, and a test compares that copy with these values: the Wiki's Proxy
 * matcher and zone rewrites, Workshop's Worker routes, asset prefix, image
 * path and static headers, and Scripts' asset prefix and Proxy matcher.
 * See "Zone routes and domains" in docs/architecture/project-structure.md.
 */

export const ZONE_PATHS = Object.freeze({
  workshop: Object.freeze({ basePath: '/workshop', assetPrefix: '/workshop-static' } as const),
  scripts: Object.freeze({ basePath: '/scripts', assetPrefix: '/scripts-static' } as const),
});

type ZoneName = keyof typeof ZONE_PATHS;

function isAtOrBelow(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** The zone whose base path or asset prefix a pathname is or lies below; null for a path the Wiki serves. */
export function zoneOfPathname(pathname: string): ZoneName | null {
  for (const zone of Object.keys(ZONE_PATHS) as ZoneName[]) {
    const { basePath, assetPrefix } = ZONE_PATHS[zone];
    if (isAtOrBelow(pathname, basePath) || isAtOrBelow(pathname, assetPrefix)) return zone;
  }
  return null;
}
