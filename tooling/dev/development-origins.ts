import { developmentPort, developmentPortOffset } from '@daoyuan/config/development-ports';

/** Keep Wiki's local authentication and public URLs on its shifted listener. */
export function wikiDevelopmentOrigins(environment: Readonly<NodeJS.ProcessEnv>): NodeJS.ProcessEnv {
  if (developmentPortOffset(environment) === 0) return {};
  const origin = `http://127.0.0.1:${developmentPort('wiki', environment)}`;
  return {
    DAOYUAN_AUTH_ORIGIN: origin,
    NEXT_PUBLIC_SITE_URL: origin,
    NEXT_PUBLIC_CANONICAL_ORIGIN: origin,
  };
}
