import { normalizeVersionKey, type VersionKey } from '../config/versions';
import { characterPath } from './characterRoute';
import {
  normalizeDirectShareText,
  normalizeShareFragment,
  normalizeShareId,
  normalizeShareMessage,
  normalizeShareRev,
  type ShareRev,
} from './share';

const SHARE_EXPIRED_PARAM = 'shareExpired';
const SHARE_LANDING_PARAMS = new Set(['share', 'name', 'version', 'rev', 'message', 'fragment', SHARE_EXPIRED_PARAM]);

export type ParsedShareLanding =
  | { kind: 'none'; expired: false }
  | { kind: 'expired'; expired: true }
  | { kind: 'invalid'; expired: false }
  | { kind: 'short'; shareId: string; expired: false }
  | {
      kind: 'direct';
      name: string;
      version: VersionKey;
      rev?: ShareRev;
      message?: string;
      fragment?: string;
      expired: false;
    };

export function hasShareLandingParams(params: URLSearchParams): boolean {
  for (const key of SHARE_LANDING_PARAMS) {
    if (params.has(key)) return true;
  }
  return false;
}

export function buildCleanGalleryPath(pathname: string, params: URLSearchParams): string {
  const clean = new URLSearchParams();
  for (const [key, value] of params) {
    if (!SHARE_LANDING_PARAMS.has(key)) clean.append(key, value);
  }
  const query = clean.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export function parseShareLandingSearchParams(params: URLSearchParams): ParsedShareLanding {
  if (params.get(SHARE_EXPIRED_PARAM) === '1') return { kind: 'expired', expired: true };

  const shareId = normalizeShareId(params.get('share'));
  if (shareId) return { kind: 'short', shareId, expired: false };

  if (!hasShareLandingParams(params)) return { kind: 'none', expired: false };

  const name = params.get('name')?.trim() ?? '';
  const version = normalizeVersionKey(params.get('version'));
  if (!name || !version) return { kind: 'invalid', expired: false };

  const message = normalizeShareMessage(normalizeDirectShareText(params.get('message')));
  const fragment = normalizeShareFragment(normalizeDirectShareText(params.get('fragment')));
  const rev = fragment ? 2 : normalizeShareRev(params.get('rev'));

  return {
    kind: 'direct',
    name,
    version,
    ...(rev ? { rev } : {}),
    ...(message ? { message } : {}),
    ...(fragment ? { fragment } : {}),
    expired: false,
  };
}

export function buildShortShareModalPath({
  shareId,
  version,
  name,
}: {
  shareId: string;
  version: VersionKey;
  name: string;
}): import('next').Route {
  const params = new URLSearchParams();
  params.set('share', shareId);
  return `${characterPath(version, name)}?${params.toString()}` as import('next').Route;
}

export function buildDirectShareModalPath(payload: Extract<ParsedShareLanding, { kind: 'direct' }>): import('next').Route {
  const params = new URLSearchParams();
  if (payload.rev) params.set('rev', String(payload.rev));
  if (payload.message) params.set('message', payload.message);
  if (payload.fragment) params.set('fragment', payload.fragment);
  const query = params.toString();
  return (query ? `${characterPath(payload.version, payload.name)}?${query}` : characterPath(payload.version, payload.name)) as import('next').Route;
}
