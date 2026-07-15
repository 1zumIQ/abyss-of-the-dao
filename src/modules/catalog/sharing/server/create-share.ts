import 'server-only';

import { normalizePortraitVariant } from '@/modules/catalog/character/domain';
import { findDatasetCharacterByName } from '@/modules/catalog/character/query';
import {
  DEFAULT_SHARE_REV,
  normalizeShareFragment,
  normalizeShareMessage,
  normalizeShareRev,
  type CreateSharePayload,
  type CreateShareResult,
} from '@/modules/catalog/sharing/domain';
import { normalizeVersionKey } from '@/modules/catalog/versioning';
import {
  getRequestHeadersOrigin,
  type HttpHeaderReader,
} from '@/platform/http/server';
import {
  SHARE_TTL_SECONDS,
  createShareId,
  defaultShareStore,
  type SharePayload,
  type ShareStore,
} from './share-repository';

type CreateShareLinkOptions = {
  origin: string;
  store?: Pick<ShareStore, 'create'>;
  createId?: () => string;
  now?: () => Date;
  findCharacter?: typeof findDatasetCharacterByName;
};

export async function createShareLink(
  payload: CreateSharePayload,
  {
    origin,
    store = defaultShareStore,
    createId = createShareId,
    now = () => new Date(),
    findCharacter = findDatasetCharacterByName,
  }: CreateShareLinkOptions,
): Promise<CreateShareResult> {
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  const message = normalizeShareMessage(payload.message);
  const fragment = normalizeShareFragment(payload.fragment);
  const rev = fragment ? 2 : (normalizeShareRev(payload.rev) ?? DEFAULT_SHARE_REV);
  const portrait = normalizePortraitVariant(payload.portrait);

  if (!name) throw new Error('Name is required');

  const version = normalizeVersionKey(payload.version);
  if (!version) throw new Error('Invalid version');

  const character = await findCharacter(version, name);
  if (!character) throw new Error('Character not found');

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const id = createId();
    const storePayload: SharePayload = {
      schemaVersion: 1,
      name: character.name,
      version,
      ...(rev ? { rev } : {}),
      ...(portrait ? { portrait } : {}),
      ...(message ? { message } : {}),
      ...(fragment ? { fragment } : {}),
      createdAt: now().toISOString(),
    };
    const created = await store.create(id, storePayload, SHARE_TTL_SECONDS);
    if (created) {
      return {
        id,
        url: `${origin}/share/${id}`,
        expiresInSeconds: SHARE_TTL_SECONDS,
      };
    }
  }

  throw new Error('Unable to create share link');
}

export async function createShareLinkForRequest(
  payload: CreateSharePayload,
  headers: HttpHeaderReader,
): Promise<CreateShareResult> {
  return createShareLink(payload, {
    origin: getRequestHeadersOrigin(headers, {
      fallbackUrl: 'https://localhost:3000',
    }),
  });
}
