import 'server-only';

import { normalizePortraitVariant } from '@daoyuan/content/character/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import {
  DEFAULT_SHARE_REV,
  normalizeShareFragment,
  normalizeShareMessage,
  normalizeShareRev,
  type CreateSharePayload,
  type CreateShareResult,
} from '@daoyuan/sharing/domain';
import {
  SHARE_TTL_SECONDS,
  createShareId,
  type SharePayload,
  type ShareStore,
} from './share-repository';

/**
 * Resolves and authorizes a requested share subject for the composing App;
 * null means the subject does not exist.
 */
export type ShareSubjectResolver = (
  subject: Readonly<{ name: string; version: string }>,
) => Promise<Readonly<{ name: string; version: VersionKey }> | null>;

type CreateShareLinkOptions = {
  origin: string;
  store: Pick<ShareStore, 'create'>;
  resolveSubject: ShareSubjectResolver;
  createId?: () => string;
  now?: () => Date;
};

export async function createShareLink(
  payload: CreateSharePayload,
  {
    origin,
    store,
    resolveSubject,
    createId = createShareId,
    now = () => new Date(),
  }: CreateShareLinkOptions,
): Promise<CreateShareResult> {
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  const message = normalizeShareMessage(payload.message);
  const fragment = normalizeShareFragment(payload.fragment);
  const rev = fragment ? 2 : (normalizeShareRev(payload.rev) ?? DEFAULT_SHARE_REV);
  const portrait = normalizePortraitVariant(payload.portrait);

  if (!name) throw new Error('Name is required');

  const subject = await resolveSubject({ name, version: payload.version });
  if (!subject) throw new Error('Character not found');

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const id = createId();
    const storePayload: SharePayload = {
      name: subject.name,
      version: subject.version,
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
