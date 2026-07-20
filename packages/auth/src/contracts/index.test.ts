import { describe, expect, it } from 'vitest';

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
      issuedAt: 1_784_294_400,
    })).toEqual({
      principal: { provider: 'discord', subject: '123456789012345678' },
      identitySnapshot: {
        username: 'dao_user',
        displayName: '道友',
        avatarHash: 'a_abcdef123456',
      },
      issuedAt: 1_784_294_400,
    });
  });

  it('rejects provider data and fields outside the shared DTO', () => {
    expect(verifiedAuthSessionSchema.safeParse({
      principal: { provider: 'discord', subject: 'not-a-discord-id' },
      identitySnapshot: { username: 'x', displayName: 'X', avatarHash: null },
      issuedAt: 1_784_294_400,
    }).success).toBe(false);
    expect(verifiedAuthSessionSchema.safeParse({
      principal: { provider: 'discord', subject: '123', accessToken: 'secret' },
      identitySnapshot: { username: 'x', displayName: 'X', avatarHash: null },
      issuedAt: 1_784_294_400,
    }).success).toBe(false);
    expect(verifiedAuthSessionSchema.safeParse({
      principal: { provider: 'discord', subject: '123' },
      identitySnapshot: { username: 'x', displayName: 'X', avatarHash: null },
      issuedAt: -1,
    }).success).toBe(false);
  });
});
