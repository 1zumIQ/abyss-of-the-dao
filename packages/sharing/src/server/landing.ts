import 'server-only';

import { normalizeVersionKey, type VersionKey } from '@daoyuan/content/versioning';
import type { CharacterRecord } from '@daoyuan/content/character/domain';
import {
  LEGACY_SHARE_VERSION_KEY,
  normalizeDirectShareText,
  normalizeShareFragment,
  normalizeShareId,
  normalizeShareLandingPayload,
  normalizeShareMessage,
  normalizeShareRev,
  type ShareLandingPayload,
} from '@daoyuan/sharing/domain';
import type { ShareStore } from '.';

export const SHARE_LANDING_EXPIRED_TOAST = "This share link has expired";

type ShareLandingInvalidReason =
  | 'share-id-required'
  | 'version-required'
  | 'invalid-version'
  | 'name-required'
  | 'character-not-found'
  | 'invalid-payload';

type ReadyShareLanding = {
  kind: 'ready';
  source: 'short' | 'direct';
  title: string;
  description: string;
  ogImagePath: string;
  version: VersionKey;
  character: CharacterRecord;
  shareLanding: ShareLandingPayload;
  shareId?: string;
};

type ExpiredShareLanding = {
  kind: 'expired';
  toastMessage: typeof SHARE_LANDING_EXPIRED_TOAST;
  title: string;
  description: string;
  ogImagePath: string;
};

type InvalidShareLanding = {
  kind: 'invalid';
  reason: ShareLandingInvalidReason;
};

export type ShareLandingResult = ReadyShareLanding | ExpiredShareLanding | InvalidShareLanding;

/** What share landings read: the stored shares, the shared characters and the site's titles. */
export type ShareLandingSources = Readonly<{
  store: Pick<ShareStore, 'get'>;
  catalog: Readonly<{
    findDatasetCharacterByName(version: VersionKey, name: string): Promise<CharacterRecord | null>;
    getCharacterTermSummary(version: VersionKey, character: CharacterRecord): Promise<string>;
  }>;
  site: Readonly<{
    name: string;
    formatTitle(...parts: string[]): string;
  }>;
}>;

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

/** Resolves short and direct share links into their landing page. */
export function createShareLandingResolver({ store, catalog, site }: ShareLandingSources) {
  const expiredDescription = `This share link has expired. Visit the ${site.name} home page.`;

  function titleForShare(character: CharacterRecord, payload: ShareLandingPayload): string {
    const isFragmentShare = payload.rev === 2 || Boolean(payload.fragment);
    return site.formatTitle(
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
      title: titleForShare(character, shareLanding),
      description: await catalog.getCharacterTermSummary(version, character),
      ogImagePath: source === 'short' && shareId
        ? buildShortShareOgImagePath(shareId)
        : buildDirectShareOgImagePath(character.name, version, shareLanding),
      version,
      character,
      shareLanding,
      ...(shareId ? { shareId } : {}),
    };
  }
  function buildExpiredShareLanding(): ExpiredShareLanding {
    const params = new URLSearchParams();
    params.set('expired', '1');
    return {
      kind: 'expired',
      toastMessage: SHARE_LANDING_EXPIRED_TOAST,
      title: site.formatTitle("Share expired"),
      description: expiredDescription,
      ogImagePath: `/api/og?${params.toString()}`,
    };
  }
  async function resolveShortShareLanding(
    shareIdValue: unknown,
  ): Promise<ShareLandingResult> {
    const shareId = normalizeShareId(shareIdValue);
    if (!shareId) return { kind: 'invalid', reason: 'share-id-required' };

    const storedPayload = await store.get(shareId);
    if (!storedPayload) return buildExpiredShareLanding();

    const version = normalizeVersionKey(storedPayload.version ?? LEGACY_SHARE_VERSION_KEY);
    if (!version) return { kind: 'invalid', reason: 'invalid-payload' };

    const character = await catalog.findDatasetCharacterByName(version, storedPayload.name);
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
  async function resolveDirectShareLanding(searchParams: URLSearchParams): Promise<ShareLandingResult> {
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
    const character = await catalog.findDatasetCharacterByName(version, name);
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

  return Object.freeze({ resolveShortShareLanding, resolveDirectShareLanding });
}
