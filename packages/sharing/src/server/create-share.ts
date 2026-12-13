import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { normalizePortraitVariant } from '@daoyuan/content/character/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { Locale } from '@daoyuan/i18n/core';
import { localizedPathname } from '@daoyuan/i18n/routing';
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
  /** The sharer's interface language: the link opens in it and the record keeps it. */
  locale: Locale;
  store: Pick<ShareStore, 'create'>;
  resolveSubject: ShareSubjectResolver;
  createId?: () => string;
  now?: () => Date;
};

export function createShareLink(
  payload: CreateSharePayload,
  {
    origin,
    locale,
    store,
    resolveSubject,
    createId = createShareId,
    now = () => new Date(),
  }: CreateShareLinkOptions,
): Promise<CreateShareResult> {
  return runPromise(Effect.gen(function* () {
    const name = typeof payload.name === 'string' ? payload.name.trim() : '';
    const message = normalizeShareMessage(payload.message);
    const fragment = normalizeShareFragment(payload.fragment);
    const rev = fragment ? 2 : (normalizeShareRev(payload.rev) ?? DEFAULT_SHARE_REV);
    const portrait = normalizePortraitVariant(payload.portrait);

    if (!name) return yield* Effect.fail(new Error('Name is required'));

    const subject = yield* portStep(() => resolveSubject({ name, version: payload.version }));
    if (!subject) return yield* Effect.fail(new Error('Character not found'));

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const id = createId();
      const storePayload: SharePayload = {
        name: subject.name,
        version: subject.version,
        ...(rev ? { rev } : {}),
        ...(portrait ? { portrait } : {}),
        ...(message ? { message } : {}),
        ...(fragment ? { fragment } : {}),
        locale,
        createdAt: now().toISOString(),
      };
      const created = yield* portStep(() => store.create(id, storePayload, SHARE_TTL_SECONDS));
      if (created) {
        return {
          id,
          url: `${origin}${localizedPathname(`/share/${id}`, locale)}`,
          expiresInSeconds: SHARE_TTL_SECONDS,
        };
      }
    }

    return yield* Effect.fail(new Error('Unable to create share link'));
  }));
}
