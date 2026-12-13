import 'server-only';

import { randomBytes } from 'node:crypto';
import {
  DPOP_ACCESS_TOKEN_SCHEMA_VERSION,
  DPOP_ACCESS_TOKEN_TYPE,
  createDpopAccessTokenClaims,
  deriveDpopAccessTokenKey,
  verifyDpopAccessToken,
  type DpopConsumerPolicy,
  type VerifiedDpopAccessToken,
} from '@daoyuan/auth/server/dpop-consumer';
import { SignJWT } from 'jose';
import type { DaoyuanWikiLegalVersion } from '@daoyuan/auth/contracts';
import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

type AccessTokenConfig = Readonly<{
  environment: AuthEnvironment;
  sessionSecret: Uint8Array;
}>;

type RandomBytes = (size: number) => Uint8Array;

export { DPOP_ACCESS_TOKEN_SCHEMA_VERSION };
export type { VerifiedDpopAccessToken };

export const mintDpopConsumerAccessToken = Effect.fn('auth.mint-dpop-consumer-access-token')(function* (
  policy: DpopConsumerPolicy,
  subject: string,
  jkt: string,
  legalVersion: DaoyuanWikiLegalVersion,
  config: AccessTokenConfig,
  now: Date = new Date(),
  getRandomBytes: RandomBytes = randomBytes,
): Effect.fn.Return<{ accessToken: string; expiresAt: string }, unknown> {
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
    .sign(deriveDpopAccessTokenKey(config)));
  return {
    accessToken,
    expiresAt: new Date(claims.exp * 1_000).toISOString(),
  };
});

export function verifyDpopConsumerAccessToken(
  accessToken: string,
  policy: DpopConsumerPolicy,
  config: AccessTokenConfig,
  now = new Date(),
): Effect.Effect<VerifiedDpopAccessToken | null> {
  return verifyDpopAccessToken(
    accessToken,
    policy,
    config,
    { now: () => now },
  );
}
