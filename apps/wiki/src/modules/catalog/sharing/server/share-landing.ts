import 'server-only';

import { cache } from 'react';
import { DEFAULT_VERSION_KEY, normalizeVersionKey, type VersionKey } from '@daoyuan/catalog/versioning';
import type { CharacterRecord } from '@daoyuan/catalog/character/domain';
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
import {
  findDatasetCharacterByName,
  getCharacterTermSummary,
} from '@/modules/catalog/character/query';
import {
  formatWikiTitle,
  WIKI_SITE_NAME,
} from '@/modules/catalog/publishing/metadata';
import { defaultShareStore, type ShareStore } from './share-repository';

export const SHARE_LANDING_EXPIRED_TOAST = "This share link has expired";
const SHARE_EXPIRED_DESCRIPTION = `This share link has expired. Visit the ${WIKI_SITE_NAME} home page.`;

export type ShareLandingInvalidReason =
  | 'share-id-required'
  | 'version-required'
  | 'invalid-version'
  | 'name-required'
  | 'character-not-found'
  | 'invalid-payload';

export type ReadyShareLanding = {
  kind: 'ready';
  source: 'short' | 'direct';
  backgroundVersion: VersionKey;
  modalClosePath: import('next').Route;
  title: string;
  description: string;
  ogImagePath: string;
  version: VersionKey;
  character: CharacterRecord;
  shareLanding: ShareLandingPayload;
  shareId?: string;
};

export type ExpiredShareLanding = {
  kind: 'expired';
  backgroundVersion: VersionKey;
  modalClosePath: import('next').Route;
  toastMessage: typeof SHARE_LANDING_EXPIRED_TOAST;
  title: string;
  description: string;
  ogImagePath: string;
};

export type InvalidShareLanding = {
  kind: 'invalid';
  reason: ShareLandingInvalidReason;
};

export type ShareLandingResult = ReadyShareLanding | ExpiredShareLanding | InvalidShareLanding;

type ShareLandingOptions = {
  store?: Pick<ShareStore, 'get'>;
};

const BACKGROUND_VERSION = DEFAULT_VERSION_KEY;
const MODAL_CLOSE_PATH = `/${BACKGROUND_VERSION}` as import('next').Route;

function titleForShare(character: CharacterRecord, payload: ShareLandingPayload): string {
  const isFragmentShare = payload.rev === 2 || Boolean(payload.fragment);
  return formatWikiTitle(
    isFragmentShare ? `${character.name} character lore excerpt` : character.name,
  );
}

async function buildReadyResult({
  source,
  character,
  version,
  shareLanding,
  shareId,
}: {
  source: 'short' | 'direct';
  character: CharacterRecord;
  version: VersionKey;
  shareLanding: ShareLandingPayload;
  shareId?: string;
}): Promise<ReadyShareLanding> {
  return {
    kind: 'ready',
    source,
    backgroundVersion: BACKGROUND_VERSION,
    modalClosePath: MODAL_CLOSE_PATH,
    title: titleForShare(character, shareLanding),
    description: await getCharacterTermSummary(version, character),
    ogImagePath: source === 'short' && shareId
      ? buildShortShareOgImagePath(shareId)
      : buildDirectShareOgImagePath(character.name, version, shareLanding),
    version,
    character,
    shareLanding,
    ...(shareId ? { shareId } : {}),
  };
}

function buildShortShareOgImagePath(shareId: string): string {
  const params = new URLSearchParams();
  params.set('share', shareId);
  return `/api/og?${params.toString()}`;
}

function buildDirectShareOgImagePath(name: string, version: VersionKey, payload: ShareLandingPayload): string {
  const params = new URLSearchParams();
  params.set('name', name);
  params.set('version', version);
  if (payload.rev) params.set('rev', String(payload.rev));
  if (payload.portrait) params.set('portrait', payload.portrait);
  if (payload.message) params.set('message', payload.message);
  if (payload.fragment) params.set('fragment', payload.fragment);
  return `/api/og?${params.toString()}`;
}

export function buildExpiredShareLanding(): ExpiredShareLanding {
  const params = new URLSearchParams();
  params.set('expired', '1');
  return {
    kind: 'expired',
    backgroundVersion: BACKGROUND_VERSION,
    modalClosePath: MODAL_CLOSE_PATH,
    toastMessage: SHARE_LANDING_EXPIRED_TOAST,
    title: formatWikiTitle("Share expired"),
    description: SHARE_EXPIRED_DESCRIPTION,
    ogImagePath: `/api/og?${params.toString()}`,
  };
}

export async function resolveShortShareLanding(
  shareIdValue: unknown,
  options: ShareLandingOptions = {},
): Promise<ShareLandingResult> {
  const shareId = normalizeShareId(shareIdValue);
  if (!shareId) return { kind: 'invalid', reason: 'share-id-required' };

  const store = options.store ?? defaultShareStore;
  const storedPayload = await store.get(shareId);
  if (!storedPayload) return buildExpiredShareLanding();

  const version = normalizeVersionKey(storedPayload.version ?? LEGACY_SHARE_VERSION_KEY);
  if (!version) return { kind: 'invalid', reason: 'invalid-payload' };

  const character = await findDatasetCharacterByName(version, storedPayload.name);
  if (!character) return { kind: 'invalid', reason: 'character-not-found' };

  const shareLanding = normalizeShareLandingPayload({
    ...storedPayload,
    name: character.name,
    version,
  });
  if (!shareLanding) return { kind: 'invalid', reason: 'invalid-payload' };

  return buildReadyResult({
    source: 'short',
    character,
    version,
    shareLanding,
    shareId,
  });
}

export async function resolveDirectShareLanding(searchParams: URLSearchParams): Promise<ShareLandingResult> {
  const directVersionParam = searchParams.get('version');
  if (!directVersionParam) return { kind: 'invalid', reason: 'version-required' };

  const version = normalizeVersionKey(directVersionParam);
  if (!version) return { kind: 'invalid', reason: 'invalid-version' };

  const name = searchParams.get('name')?.trim() ?? '';
  if (!name) return { kind: 'invalid', reason: 'name-required' };

  const message = normalizeShareMessage(normalizeDirectShareText(searchParams.get('message')));
  const fragment = normalizeShareFragment(normalizeDirectShareText(searchParams.get('fragment')));
  const rev = fragment ? 2 : normalizeShareRev(searchParams.get('rev'));
  const portrait = searchParams.get('portrait');
  const character = await findDatasetCharacterByName(version, name);
  if (!character) return { kind: 'invalid', reason: 'character-not-found' };

  const shareLanding = normalizeShareLandingPayload({
    name: character.name,
    version,
    ...(rev ? { rev } : {}),
    ...(portrait ? { portrait } : {}),
    ...(message ? { message } : {}),
    ...(fragment ? { fragment } : {}),
  });
  if (!shareLanding) return { kind: 'invalid', reason: 'invalid-payload' };

  return buildReadyResult({
    source: 'direct',
    character,
    version,
    shareLanding,
  });
}

export function searchParamsRecordToURLSearchParams(searchParams: Record<string, string | string[] | undefined>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (typeof value === 'undefined') continue;
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
      continue;
    }
    params.append(key, value);
  }
  return params;
}

export const resolveCachedShortShareLanding = cache(async (shareId: string) => {
  return resolveShortShareLanding(shareId);
});

export const resolveCachedDirectShareLanding = cache(async (query: string) => {
  return resolveDirectShareLanding(new URLSearchParams(query));
});
