import 'server-only';

import { normalizeVersionKey } from '@daoyuan/catalog/versioning';

import { notFoundResponse } from './boundary-response';

function isRscRequest(request: Request, pathname: string): boolean {
  return pathname.endsWith('.rsc') || request.headers.get('RSC') === '1';
}

function isCurrentModalNamespace(pathname: string): boolean {
  return pathname === '/modal' || pathname.startsWith('/modal/');
}

function isLegacyModalNamespace(pathname: string): boolean {
  const [, backgroundVersion, namespace] = pathname.split('/');
  return namespace === 'modal' && normalizeVersionKey(backgroundVersion) !== undefined;
}

/**
 * Keep modal slot URLs as an internal RSC transport boundary. vinext exposes
 * the root parallel-slot catch-all as a document route, so hard navigation
 * must be rejected before the framework can return an empty 200 shell.
 */
export function rejectDirectModalRouteRequest(request: Request): Response | null {
  const pathname = new URL(request.url).pathname;

  if (isLegacyModalNamespace(pathname)) return notFoundResponse();
  if (!isCurrentModalNamespace(pathname) || isRscRequest(request, pathname)) return null;

  return notFoundResponse();
}
