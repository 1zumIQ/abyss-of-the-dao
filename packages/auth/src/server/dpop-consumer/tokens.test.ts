import { hkdfSync } from 'node:crypto';
import {
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import {
  WIKI_APPLAUSE_CONSUMER_POLICY,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
} from './policy';
import {
  DPOP_ACCESS_TOKEN_KEY_SALT,
  DPOP_ACCESS_TOKEN_TYPE,
  DPOP_GRANT_AUDIENCE,
  DPOP_GRANT_KEY_SALT,
  DPOP_GRANT_TYPE,
  createDpopAccessTokenClaims,
  createDpopGrantClaims,
  deriveDpopAccessTokenKey,
  deriveDpopGrantKey,
  verifyDpopAccessToken,
  verifyDpopGrant,
  type DpopTokenKeyConfig,
} from './tokens';

const NOW = new Date('2026-07-24T08:00:00.000Z');
const SUBJECT = 'a'.repeat(64);
const JKT = 'j'.repeat(43);
const CONFIG: DpopTokenKeyConfig = {
  environment: 'preview',
  sessionSecret: Uint8Array.from({ length: 32 }, (_, index) => index + 1),
};
const CLOCK = { now: () => NOW };

describe('shared DPoP token primitives', () => {
  it('derives purpose- and environment-isolated HS256 keys with the fixed HKDF inputs', () => {
    const expectedGrant = new Uint8Array(hkdfSync(
      'sha256',
      CONFIG.sessionSecret,
      Buffer.from(DPOP_GRANT_KEY_SALT, 'utf8'),
      Buffer.from('environment:preview', 'utf8'),
      32,
    ));
    const expectedAccess = new Uint8Array(hkdfSync(
      'sha256',
      CONFIG.sessionSecret,
      Buffer.from(DPOP_ACCESS_TOKEN_KEY_SALT, 'utf8'),
      Buffer.from('environment:preview', 'utf8'),
      32,
    ));

    expect(deriveDpopGrantKey(CONFIG)).toEqual(expectedGrant);
    expect(deriveDpopAccessTokenKey(CONFIG)).toEqual(expectedAccess);
    expect(deriveDpopGrantKey(CONFIG)).not.toEqual(deriveDpopAccessTokenKey(CONFIG));
    expect(deriveDpopGrantKey({
      ...CONFIG,
      environment: 'production',
    })).not.toEqual(expectedGrant);
  });

  it('creates and verifies a fixed 30-day grant with a sorted frozen allowlist', async () => {
    const claims = createDpopGrantClaims({
      subject: SUBJECT,
      jkt: JKT,
      consumerPolicyIds: [
        WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
        WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      ],
      config: CONFIG,
      now: NOW,
    });
    const grant = await new SignJWT(claims)
      .setProtectedHeader({ alg: 'HS256', typ: DPOP_GRANT_TYPE })
      .sign(deriveDpopGrantKey(CONFIG));

    expect(claims.aud).toBe(DPOP_GRANT_AUDIENCE);
    expect(claims.exp - claims.iat).toBe(30 * 24 * 60 * 60);
    expect(claims.consumerPolicyIds).toEqual([
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    ]);
    await expect(verifyDpopGrant(grant, CONFIG, CLOCK)).resolves.toEqual({
      subject: SUBJECT,
      jkt: JKT,
      consumerPolicyIds: claims.consumerPolicyIds,
      issuedAt: claims.iat,
      expiresAt: claims.exp,
    });
    await expect(verifyDpopGrant(grant, {
      ...CONFIG,
      environment: 'production',
    }, CLOCK)).resolves.toBeNull();
    const extendedHeader = await new SignJWT(claims)
      .setProtectedHeader({ alg: 'HS256', typ: DPOP_GRANT_TYPE, kid: 'forbidden' })
      .sign(deriveDpopGrantKey(CONFIG));
    await expect(verifyDpopGrant(extendedHeader, CONFIG, CLOCK)).resolves.toBeNull();
  });

  it('binds access-token claims to exactly one shared policy', async () => {
    const claims = createDpopAccessTokenClaims({
      subject: SUBJECT,
      jkt: JKT,
      tokenId: 't'.repeat(32),
      policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      config: CONFIG,
      now: NOW,
    });
    const accessToken = await new SignJWT(claims)
      .setProtectedHeader({ alg: 'HS256', typ: DPOP_ACCESS_TOKEN_TYPE })
      .sign(deriveDpopAccessTokenKey(CONFIG));

    await expect(verifyDpopAccessToken(
      accessToken,
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      CONFIG,
      CLOCK,
    )).resolves.toMatchObject({
      subject: SUBJECT,
      jkt: JKT,
      policyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      tokenId: 't'.repeat(32),
    });
    await expect(verifyDpopAccessToken(
      accessToken,
      WIKI_APPLAUSE_CONSUMER_POLICY,
      CONFIG,
      CLOCK,
    )).resolves.toBeNull();
  });
});
