import 'server-only';

import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { Locale } from '@daoyuan/i18n/core';
import {
  normalizeShareRequest,
  type CreateShareResult,
  type Share,
  type ShareRequest,
} from '@daoyuan/sharing/domain';
import {
  SHARE_TTL_SECONDS,
  createShareId,
  type ShareStore,
} from './share-repository';

/**
 * Confirms a requested share with the App that owns its subject, by the name
 * that owner gives it; null when the App shows no such subject.
 */
export type ShareSubjectResolver = (share: Share) => Promise<Share | null>;

export class WorkshopSharesDisabled extends Data.TaggedError('WorkshopSharesDisabled') {}

type CreateShareLinkOptions = {
  origin: string;
  /** The sharer's interface language, which the record keeps. */
  locale: Locale;
  store: Pick<ShareStore, 'create'>;
  workshopSharesEnabled(): Promise<boolean>;
  resolveSubject: ShareSubjectResolver;
  /** The App's landing page of a share, in the sharer's language. */
  landingPath(shareId: string): string;
  createId?: () => string;
  now?: () => Date;
};

export function createShareLink(
  request: ShareRequest,
  {
    origin,
    locale,
    store,
    workshopSharesEnabled,
    resolveSubject,
    landingPath,
    createId = createShareId,
    now = () => new Date(),
  }: CreateShareLinkOptions,
): Promise<CreateShareResult> {
  return runPromise(Effect.gen(function* () {
    const requested = normalizeShareRequest(request);
    if (requested && requested.kind !== 'character' && !(yield* portStep(workshopSharesEnabled))) {
      return yield* Effect.fail(new WorkshopSharesDisabled());
    }
    const share = requested && (yield* portStep(() => resolveSubject(requested)));
    if (!share) return yield* Effect.fail(new Error('Share subject not found'));

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const id = createId();
      const created = yield* portStep(() => store.create(
        id,
        { ...share, locale, createdAt: now().toISOString() },
        SHARE_TTL_SECONDS,
      ));
      if (created) return { url: `${origin}${landingPath(id)}` };
    }

    return yield* Effect.fail(new Error('Unable to create share link'));
  }));
}
