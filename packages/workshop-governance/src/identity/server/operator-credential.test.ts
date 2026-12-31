import { describe, expect, it } from 'vitest';

import {
  readWorkshopOperatorCredentialConfig,
  verifyWorkshopOperatorBearer,
} from './operator-credential';

const operatorToken = 'b3BlcmF0b3ItdG9rZW4tZm9yLXByZXZpZXctMDEyMzQ1Njc4OQ';
const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';

function configured(
  overrides: Readonly<Record<string, string | undefined>> = {},
): Readonly<Record<string, string | undefined>> {
  return {
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    DAOYUAN_WORKSHOP_OPERATOR_TOKEN: operatorToken,
    DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: profileId,
    ...overrides,
  };
}

function request(authorization?: string, cookie?: string): Request {
  const headers = new Headers();
  if (authorization !== undefined) headers.set('authorization', authorization);
  if (cookie !== undefined) headers.set('cookie', cookie);
  return new Request('https://workshop.example/workshop/api/drafts', { headers });
}

describe('Workshop operator credential', () => {
  it('verifies only the exact Bearer token as the configured Profile', () => {
    expect(verifyWorkshopOperatorBearer(request(`Bearer ${operatorToken}`), configured()))
      .toEqual({ kind: 'verified', profileId });
    expect(verifyWorkshopOperatorBearer(
      request(`Bearer ${operatorToken}`, 'daoyuan-session=admin'),
      configured(),
    )).toEqual({ kind: 'verified', profileId });
  });

  it('rejects any other Bearer credential', () => {
    for (const authorization of [
      `Bearer ${'x'.repeat(operatorToken.length)}`,
      `Bearer ${operatorToken} extra`,
      `bearer ${operatorToken}`,
      `BEARER ${operatorToken}`,
      'Bearer',
      `Bearer ${'x'.repeat(300)}`,
    ]) {
      expect(verifyWorkshopOperatorBearer(request(authorization), configured()))
        .toEqual({ kind: 'rejected' });
    }
  });

  it('leaves requests without a Bearer credential to their own authentication', () => {
    for (const authorization of [undefined, 'DPoP access-token', 'Basic YWRtaW46YWRtaW4=', 'Bearertoken']) {
      expect(verifyWorkshopOperatorBearer(request(authorization, 'daoyuan-session=admin'), configured()))
        .toEqual({ kind: 'absent' });
    }
  });

  it('is off outside an enabled zone or with an invalid or reused configuration, and says which', () => {
    const invalid = (reason: string) => ({ kind: 'invalid', reason });
    for (const [environment, state] of [
      [configured({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' }), { kind: 'disabled' }],
      [configured({ DAOYUAN_WORKSHOP_ZONE_ENABLED: undefined }), { kind: 'disabled' }],
      [configured({ DAOYUAN_WORKSHOP_OPERATOR_TOKEN: undefined, DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: undefined }), { kind: 'disabled' }],
      [configured({ DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'c2hvcnQ' }), invalid('credential_malformed')],
      [configured({ DAOYUAN_WORKSHOP_OPERATOR_TOKEN: `${operatorToken}+/` }), invalid('credential_malformed')],
      // The same 37 bytes with nonzero unused bits in the final character.
      [configured({ DAOYUAN_WORKSHOP_OPERATOR_TOKEN: `${operatorToken.slice(0, -1)}R` }), invalid('credential_malformed')],
      // Canonical, but 31 bytes, one short of the minimum.
      [configured({ DAOYUAN_WORKSHOP_OPERATOR_TOKEN: Buffer.alloc(31, 1).toString('base64url') }), invalid('credential_malformed')],
      [configured({ DAOYUAN_WORKSHOP_OPERATOR_TOKEN: undefined }), invalid('credential_incomplete')],
      [configured({ DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: 'not-a-profile' }), invalid('credential_malformed')],
      [configured({ CRON_SECRET: operatorToken }), invalid('secret_shared')],
      [configured({ DAOYUAN_PRODUCTION_READINESS_SECRET: operatorToken }), invalid('secret_shared')],
      [configured({ DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: operatorToken }), invalid('secret_shared')],
    ] as const) {
      expect(readWorkshopOperatorCredentialConfig(environment)).toEqual(state);
      expect(verifyWorkshopOperatorBearer(request(`Bearer ${operatorToken}`), environment))
        .toEqual({ kind: 'absent' });
    }
    expect(readWorkshopOperatorCredentialConfig(configured({ CRON_SECRET: 'unrelated' })))
      .toEqual({ kind: 'configured', token: operatorToken, profileId });
  });
});
