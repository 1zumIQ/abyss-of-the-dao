import { hkdfSync } from 'node:crypto';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  DPOP_GRANT_AUDIENCE,
  DPOP_GRANT_TYPE,
} from '@daoyuan/auth/contracts';
import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import {
  WIKI_APPLAUSE_CONSUMER_POLICY,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
} from './policy';
import {
  DPOP_ACCESS_TOKEN_TYPE,
  createDpopAccessTokenClaims,
  createDpopGrantClaims,
  deriveDpopAccessTokenKey,
  deriveDpopGrantKey,
  verifyDpopAccessToken,
  verifyDpopGrant,
  type DpopTokenKeyConfig,
} from './tokens';
import { runPromise } from '@daoyuan/effect-kit/run';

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
    // Shipped v2 key lineage for the 0x01..0x20 secret in Preview.
    const expectedGrant = new Uint8Array(Buffer.from(
      '7fa6a819882f4fa5ee73cb4d00b7067712638cd0c752c775aee9110a58176f33', 'hex',
    ));
    const expectedAccess = new Uint8Array(Buffer.from(
      'f542e7124957c80bf45bfb46aee05b21a82913e12b17b8c31954e5ac6b00d65d', 'hex',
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
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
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
    await expect(runPromise(verifyDpopGrant(grant, CONFIG, CLOCK))).resolves.toEqual({
      kind: 'verified',
      grant: {
        subject: SUBJECT,
        jkt: JKT,
        consumerPolicyIds: claims.consumerPolicyIds,
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
        issuedAt: claims.iat,
        expiresAt: claims.exp,
      },
    });
    await expect(runPromise(verifyDpopGrant(grant, {
      ...CONFIG,
      environment: 'production',
    }, CLOCK))).resolves.toEqual({ kind: 'rejected', reason: 'grant-signature' });
    const extendedHeader = await new SignJWT(claims)
      .setProtectedHeader({ alg: 'HS256', typ: DPOP_GRANT_TYPE, kid: 'forbidden' })
      .sign(deriveDpopGrantKey(CONFIG));
    await expect(runPromise(verifyDpopGrant(extendedHeader, CONFIG, CLOCK))).resolves.toEqual({ kind: 'rejected', reason: 'grant-malformed' });
  });

  it('binds access-token claims to exactly one shared policy', async () => {
    const claims = createDpopAccessTokenClaims({
      subject: SUBJECT,
      jkt: JKT,
      tokenId: 't'.repeat(32),
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      config: CONFIG,
      now: NOW,
    });
    const accessToken = await new SignJWT(claims)
      .setProtectedHeader({ alg: 'HS256', typ: DPOP_ACCESS_TOKEN_TYPE })
      .sign(deriveDpopAccessTokenKey(CONFIG));

    await expect(runPromise(verifyDpopAccessToken(
      accessToken,
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      CONFIG,
      CLOCK,
    ))).resolves.toEqual({ subject: SUBJECT, jkt: JKT });
    await expect(runPromise(verifyDpopAccessToken(
      accessToken,
      WIKI_APPLAUSE_CONSUMER_POLICY,
      CONFIG,
      CLOCK,
    ))).rejects.toMatchObject({ reason: 'access-token-claims' });
  });

  it('rejects pre-consent grants and access tokens signed by the prior lineage', async () => {
    const issuedAt = Math.floor(NOW.getTime() / 1_000);
    const legacyGrantKey = new Uint8Array(hkdfSync(
      'sha256',
      CONFIG.sessionSecret,
      Buffer.from('daoyuan-dpop-grant-key:v1', 'utf8'),
      Buffer.from('environment:preview', 'utf8'),
      32,
    ));
    const legacyGrant = await new SignJWT({
      schemaVersion: 1,
      iss: 'daoyuan:preview',
      aud: 'urn:daoyuan:auth:dpop-grant:v1',
      sub: SUBJECT,
      iat: issuedAt,
      exp: issuedAt + 30 * 24 * 60 * 60,
      consumerPolicyIds: [WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID],
      cnf: { jkt: JKT },
    })
      .setProtectedHeader({ alg: 'HS256', typ: DPOP_GRANT_TYPE })
      .sign(legacyGrantKey);
    await expect(runPromise(verifyDpopGrant(legacyGrant, CONFIG, CLOCK))).resolves.toEqual({ kind: 'rejected', reason: 'grant-signature' });

    const legacyAccessKey = new Uint8Array(hkdfSync(
      'sha256',
      CONFIG.sessionSecret,
      Buffer.from('daoyuan-dpop-access-key:v1', 'utf8'),
      Buffer.from('environment:preview', 'utf8'),
      32,
    ));
    const legacyAccessToken = await new SignJWT({
      schemaVersion: 1,
      iss: 'daoyuan:preview',
      aud: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY.audience,
      sub: SUBJECT,
      iat: issuedAt,
      exp: issuedAt + WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY.tokenTtlSeconds,
      jti: 't'.repeat(32),
      consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      scope: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY.scope,
      cnf: { jkt: JKT },
    })
      .setProtectedHeader({ alg: 'HS256', typ: DPOP_ACCESS_TOKEN_TYPE })
      .sign(legacyAccessKey);
    await expect(runPromise(verifyDpopAccessToken(
      legacyAccessToken,
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      CONFIG,
      CLOCK,
    ))).rejects.toMatchObject({ reason: 'access-token-signature' });
  });
});
