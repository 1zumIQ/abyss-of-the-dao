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
import type { AuthEnvironment } from '@/modules/auth/session/server';

type AccessTokenConfig = Readonly<{
  environment: AuthEnvironment;
  sessionSecret: Uint8Array;
}>;

type RandomBytes = (size: number) => Uint8Array;

export { DPOP_ACCESS_TOKEN_SCHEMA_VERSION };
export type { VerifiedDpopAccessToken };

export async function mintDpopConsumerAccessToken(
  policy: DpopConsumerPolicy,
  subject: string,
  jkt: string,
  legalVersion: DaoyuanWikiLegalVersion,
  config: AccessTokenConfig,
  now = new Date(),
  getRandomBytes: RandomBytes = randomBytes,
): Promise<{ accessToken: string; expiresAt: string }> {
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
  const accessToken = await new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256', typ: DPOP_ACCESS_TOKEN_TYPE })
    .sign(deriveDpopAccessTokenKey(config));
  return {
    accessToken,
    expiresAt: new Date(claims.exp * 1_000).toISOString(),
  };
}

export function verifyDpopConsumerAccessToken(
  accessToken: string,
  policy: DpopConsumerPolicy,
  config: AccessTokenConfig,
  now = new Date(),
): Promise<VerifiedDpopAccessToken | null> {
  return verifyDpopAccessToken(
    accessToken,
    policy,
    config,
    { now: () => now },
  );
}
