import 'server-only';

import { normalizeVersionKey } from '@daoyuan/content/versioning';
import { publicPathname } from '@daoyuan/i18n/routing';
import {
  canonicalizePrewarmableRscRequestHeaders,
  createCanonicalRscRequestUrl,
} from 'vinext/internal/server/app-rsc-cache-busting';

import { boundaryPathname } from './boundary-path';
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
  const { pathname } = new URL(request.url);
  const requested = publicPathname(boundaryPathname(request) ?? pathname);

  if (isLegacyModalNamespace(requested)) return notFoundResponse();
  // The transport suffix is read as sent: an encoded one is an ordinary document path.
  if (!isCurrentModalNamespace(requested) || isRscRequest(request, pathname)) return null;

  return notFoundResponse();
}

/** The public modal transport replaces its slot; its bytes do not depend on the background. */
export function normalizeModalRscRequest(request: Request): Request {
  const url = new URL(request.url);
  if (
    (request.method !== 'GET' && request.method !== 'HEAD')
    || !isRscRequest(request, url.pathname)
    || !isCurrentModalNamespace(publicPathname(url.pathname))
  ) return request;

  const normalized = new Request(new URL(createCanonicalRscRequestUrl(request.url), url), request);
  normalized.headers.set('RSC', '1');
  for (const name of [
    'X-Vinext-Interception-Context',
    'X-Vinext-Interception-Id',
    'X-Vinext-Mounted-Slots',
    'X-Vinext-Rsc-Render-Mode',
  ]) normalized.headers.delete(name);
  canonicalizePrewarmableRscRequestHeaders(normalized.headers);
  return normalized;
}
