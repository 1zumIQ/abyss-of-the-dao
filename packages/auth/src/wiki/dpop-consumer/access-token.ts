import 'server-only';

import { randomBytes } from 'node:crypto';
import {
  DPOP_ACCESS_TOKEN_TYPE,
  DpopServiceUnavailable,
  createDpopAccessTokenClaims,
  deriveDpopAccessTokenKey,
  type DpopConsumerPolicy,
  type DpopTokenKeyConfig,
} from '@daoyuan/auth/server/dpop-consumer';
import { SignJWT } from 'jose';
import type { DaoyuanWikiLegalVersion } from '@daoyuan/auth/contracts';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

type RandomBytes = (size: number) => Uint8Array;

export const mintDpopConsumerAccessToken = Effect.fn('auth.mint-dpop-consumer-access-token')(function* (
  policy: DpopConsumerPolicy,
  subject: string,
  jkt: string,
  legalVersion: DaoyuanWikiLegalVersion,
  config: DpopTokenKeyConfig,
  now: Date = new Date(),
  getRandomBytes: RandomBytes = randomBytes,
): Effect.fn.Return<{ accessToken: string; expiresAt: string }, DpopServiceUnavailable> {
  const tokenId = Buffer.from(getRandomBytes(24)).toString('base64url');
  const claims = createDpopAccessTokenClaims({
    subject,
    jkt,
    tokenId,
    legalVersion,
    policy,
    config,
    now,
  });
  const accessToken = yield* portStep(() => new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256', typ: DPOP_ACCESS_TOKEN_TYPE })
    .sign(deriveDpopAccessTokenKey(config))).pipe(
    Effect.mapError((cause) => DpopServiceUnavailable.key('auth-token-key', cause)),
  );
  return {
    accessToken,
    expiresAt: new Date(claims.exp * 1_000).toISOString(),
  };
});
