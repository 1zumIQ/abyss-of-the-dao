import { describe, expect, it } from '@jest/globals';

import { verifiedAuthSessionSchema } from '@daoyuan/auth/contracts';

describe('shared Auth contracts', () => {
  it('exposes only a stable principal and safe Discord display snapshot', () => {
    expect(verifiedAuthSessionSchema.parse({
      principal: { provider: 'discord', subject: '123456789012345678' },
      identitySnapshot: {
        username: 'dao_user',
        displayName: '道友',
        avatarHash: 'a_abcdef123456',
      },
    })).toEqual({
      principal: { provider: 'discord', subject: '123456789012345678' },
      identitySnapshot: {
        username: 'dao_user',
        displayName: '道友',
        avatarHash: 'a_abcdef123456',
      },
    });
  });

  it('rejects provider data and fields outside the shared DTO', () => {
    expect(verifiedAuthSessionSchema.safeParse({
      principal: { provider: 'discord', subject: 'not-a-discord-id' },
      identitySnapshot: { username: 'x', displayName: 'X', avatarHash: null },
    }).success).toBe(false);
    expect(verifiedAuthSessionSchema.safeParse({
      principal: { provider: 'discord', subject: '123', accessToken: 'secret' },
      identitySnapshot: { username: 'x', displayName: 'X', avatarHash: null },
    }).success).toBe(false);
  });
});
