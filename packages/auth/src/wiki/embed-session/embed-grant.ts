import 'server-only';

import { randomBytes } from 'node:crypto';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import type { EmbedGrantRepository } from './embed-grant-repository';

export const EMBED_GRANT_TTL_SECONDS = 5 * 60;

export const createEmbedGrant = Effect.fn('auth.create-embed-grant')(function* (
  sessionToken: string,
  repository: EmbedGrantRepository,
): Effect.fn.Return<string, unknown> {
  const grant = randomBytes(24).toString('base64url');
  const stored = yield* portStep(() => repository.storeOneTimeGrant(
    grant,
    sessionToken,
    EMBED_GRANT_TTL_SECONDS,
  ));
  if (!stored) return yield* Effect.fail(new Error('Embed grant unavailable'));
  return grant;
});

export const redeemEmbedGrant = Effect.fn('auth.redeem-embed-grant')(function* (
  grant: string,
  repository: EmbedGrantRepository,
): Effect.fn.Return<string | null, unknown> {
  if (!/^[A-Za-z0-9_-]{32,64}$/u.test(grant)) return null;
  const value = yield* portStep(() => repository.consumeOneTimeGrant(grant));
  return typeof value === 'string' && value.length <= 4096 ? value : null;
});
