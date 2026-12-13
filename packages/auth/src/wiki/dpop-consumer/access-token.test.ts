import { decodeJwt, decodeProtectedHeader } from 'jose';
import { describe, expect, it } from 'vitest';

import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import {
  DPOP_ACCESS_TOKEN_SCHEMA_VERSION,
  mintDpopConsumerAccessToken,
  verifyDpopConsumerAccessToken,
} from './access-token';
import { WIKI_APPLAUSE_CONSUMER_POLICY } from './consumer-policy';
import { runPromise } from '@daoyuan/effect-kit/run';

const NOW = new Date('2026-07-23T08:00:00.000Z');
const CONFIG = {
  environment: 'development' as AuthEnvironment,
  sessionSecret: Buffer.alloc(32, 4),
};
const JKT = 'j'.repeat(43);
const SUBJECT = 'b'.repeat(64);

describe('DPoP consumer access token', () => {
  it('mints only server-registered claims with a fixed short TTL and jkt binding', async () => {
    const minted = await runPromise(mintDpopConsumerAccessToken(
      WIKI_APPLAUSE_CONSUMER_POLICY,
      SUBJECT,
      JKT,
      DAOYUAN_WIKI_LEGAL_VERSION,
      CONFIG,
      NOW,
      () => Buffer.alloc(24, 6),
    ));
    const claims = decodeJwt(minted.accessToken);

    expect(decodeProtectedHeader(minted.accessToken)).toEqual({
      alg: 'HS256',
      typ: 'daoyuan-dpop-access+jwt',
    });
    expect(claims).toMatchObject({
      schemaVersion: DPOP_ACCESS_TOKEN_SCHEMA_VERSION,
      iss: 'daoyuan:development',
      aud: WIKI_APPLAUSE_CONSUMER_POLICY.audience,
      sub: SUBJECT,
      consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      scope: WIKI_APPLAUSE_CONSUMER_POLICY.scope,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      cnf: { jkt: JKT },
      iat: NOW.getTime() / 1_000,
      exp: NOW.getTime() / 1_000 + WIKI_APPLAUSE_CONSUMER_POLICY.tokenTtlSeconds,
      jti: Buffer.alloc(24, 6).toString('base64url'),
    });
    expect(minted.expiresAt).toBe('2026-07-23T08:05:00.000Z');
    expect(claims).not.toHaveProperty('discordSubject');
    expect(claims).not.toHaveProperty('methods');
    expect(claims).not.toHaveProperty('paths');
  });

  it('verifies the exact policy audience/scope and rejects tampering or expiry', async () => {
    const minted = await runPromise(mintDpopConsumerAccessToken(
      WIKI_APPLAUSE_CONSUMER_POLICY,
      SUBJECT,
      JKT,
      DAOYUAN_WIKI_LEGAL_VERSION,
      CONFIG,
      NOW,
    ));

    await expect(runPromise(verifyDpopConsumerAccessToken(
      minted.accessToken,
      WIKI_APPLAUSE_CONSUMER_POLICY,
      CONFIG,
      NOW,
    ))).resolves.toMatchObject({
      subject: SUBJECT,
      jkt: JKT,
      policyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
    const [header, payload, signature] = minted.accessToken.split('.');
    const tampered = `${header}.${payload}.`
      + `${signature?.startsWith('a') ? 'b' : 'a'}${signature?.slice(1)}`;
    await expect(runPromise(verifyDpopConsumerAccessToken(
      tampered,
      WIKI_APPLAUSE_CONSUMER_POLICY,
      CONFIG,
      NOW,
    ))).resolves.toBeNull();
    await expect(runPromise(verifyDpopConsumerAccessToken(
      minted.accessToken,
      WIKI_APPLAUSE_CONSUMER_POLICY,
      CONFIG,
      new Date(NOW.getTime() + 6 * 60 * 1_000),
    ))).resolves.toBeNull();
  });
});
