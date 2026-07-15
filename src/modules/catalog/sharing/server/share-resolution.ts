import 'server-only';
import type { VersionKey } from '@/modules/catalog/versioning';
import { normalizePortraitVariant } from '@/modules/catalog/character/domain';
import {
  LEGACY_SHARE_VERSION_KEY,
  normalizeDirectShareText,
  normalizeShareFragment,
  normalizeShareId,
  normalizeShareLandingPayload,
  normalizeShareMessage,
  normalizeShareRev,
  type ShareLandingPayload,
} from '@/modules/catalog/sharing/domain';
import { defaultShareStore, type ShareStore } from './share-repository';

type SearchParamValue = string | string[] | undefined;

type ShareSearchParams = Record<string, SearchParamValue>;

type ResolveShareLandingOptions = {
  routeName: string;
  routeVersion: VersionKey;
  searchParams: ShareSearchParams;
  store?: ShareStore;
};

function firstSearchParam(value: SearchParamValue): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function matchesRoute(payload: ShareLandingPayload, routeName: string, routeVersion: VersionKey): boolean {
  return payload.name === routeName && payload.version === routeVersion;
}

function directShareLanding({
  routeName,
  routeVersion,
  searchParams,
}: ResolveShareLandingOptions): ShareLandingPayload | undefined {
  const message = normalizeShareMessage(normalizeDirectShareText(firstSearchParam(searchParams.message)));
  const fragment = normalizeShareFragment(normalizeDirectShareText(firstSearchParam(searchParams.fragment)));
  const rev = fragment ? 2 : normalizeShareRev(firstSearchParam(searchParams.rev));
  const portrait = normalizePortraitVariant(firstSearchParam(searchParams.portrait));

  if (!message && !fragment && !rev && !portrait) return undefined;

  return normalizeShareLandingPayload({
    name: routeName,
    version: routeVersion,
    ...(rev ? { rev } : {}),
    ...(portrait ? { portrait } : {}),
    ...(message ? { message } : {}),
    ...(fragment ? { fragment } : {}),
  }) ?? undefined;
}

export async function resolveShareLandingFromSearchParams({
  routeName,
  routeVersion,
  searchParams,
  store = defaultShareStore,
}: ResolveShareLandingOptions): Promise<ShareLandingPayload | undefined> {
  const shareId = normalizeShareId(firstSearchParam(searchParams.share));
  if (!shareId) {
    return directShareLanding({ routeName, routeVersion, searchParams, store });
  }

  try {
    const storedPayload = await store.get(shareId);
    if (!storedPayload) return undefined;

    const payload = normalizeShareLandingPayload({
      ...storedPayload,
      version: storedPayload.version ?? LEGACY_SHARE_VERSION_KEY,
    });
    if (!payload || !matchesRoute(payload, routeName, routeVersion)) return undefined;
    return payload;
  } catch {
    return undefined;
  }
}
