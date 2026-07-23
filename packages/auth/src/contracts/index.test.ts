import { describe, expect, it } from 'vitest';

import {
  AUTH_BROWSER_SCHEMA_VERSION,
  authIdentitySnapshotSchema,
  decodeAuthSessionBroadcast,
  decodeAuthSessionResponse,
  deriveDiscordPublicDisplayName,
  discordPublicDisplayNameSchema,
  encodeAuthSessionBroadcast,
  encodeAuthSessionResponse,
  verifiedAuthSessionSchema,
} from '@daoyuan/auth/contracts';

describe('shared browser session contracts', () => {
  const authenticated = {
    authenticated: true as const,
    profile: {
      username: 'dao',
      displayName: '道渊',
      avatarUrl: '/api/auth/discord/avatar' as const,
    },
    sessionKey: 'a'.repeat(24),
    expiresAt: '2026-08-14T00:00:00.000Z',
  };

  it('normalizes current and legacy session responses at the shared boundary', () => {
    const encoded = encodeAuthSessionResponse(authenticated);

    expect(encoded).toEqual({
      schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
      data: authenticated,
    });
    expect(decodeAuthSessionResponse(encoded)).toEqual(authenticated);
    expect(decodeAuthSessionResponse({ authenticated: false, ignored: true }))
      .toEqual({ authenticated: false, reason: 'unknown' });
    expect(decodeAuthSessionResponse({
      schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
      data: { authenticated: false },
    })).toEqual({ authenticated: false, reason: 'unknown' });
  });

  it.each(['cookie-missing', 'session-invalid', 'unknown'] as const)(
    'round-trips the unauthenticated reason %s through the codec',
    (reason) => {
      const response = { authenticated: false as const, reason };
      const encoded = encodeAuthSessionResponse(response);

      expect(encoded).toEqual({
        schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
        data: response,
      });
      expect(decodeAuthSessionResponse(encoded)).toEqual(response);
    },
  );

  it('fails closed for malformed and unknown-future session responses', () => {
    expect(decodeAuthSessionResponse({ authenticated: true })).toBeNull();
    expect(decodeAuthSessionResponse({
      schemaVersion: AUTH_BROWSER_SCHEMA_VERSION + 1,
      data: { authenticated: false },
      authenticated: false,
    })).toBeNull();
  });

  it('shares one versioned cross-tab session-change message', () => {
    const encoded = encodeAuthSessionBroadcast();

    expect(decodeAuthSessionBroadcast(encoded)).toEqual({ type: 'session-changed' });
    expect(decodeAuthSessionBroadcast({ schemaVersion: 1, type: 'session-changed' }))
      .toEqual({ type: 'session-changed' });
    expect(decodeAuthSessionBroadcast({ schemaVersion: 99, type: 'session-changed' }))
      .toBeNull();
  });
});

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

  it('derives one canonical public name without narrowing the raw session contract', () => {
    const rawSnapshot = {
      username: 'fallback_name',
      displayName: '  E\u0301clair  ',
      avatarHash: null,
    };

    expect(authIdentitySnapshotSchema.parse(rawSnapshot)).toEqual(rawSnapshot);
    expect(deriveDiscordPublicDisplayName(rawSnapshot)).toBe('\u00c9clair');
    expect(discordPublicDisplayNameSchema.parse('\u00c9clair')).toBe('\u00c9clair');
    expect(discordPublicDisplayNameSchema.safeParse(' E\u0301clair ').success).toBe(false);
  });

  it.each([
    ['C0', 'Unsafe\nName'],
    ['C1', 'Unsafe\u0085Name'],
    ['line separator', 'Unsafe\u2028Name'],
    ['paragraph separator', 'Unsafe\u2029Name'],
    ['Arabic letter mark', 'Unsafe\u061cName'],
    ['left-to-right mark', 'Unsafe\u200eName'],
    ['bidi embedding', 'Unsafe\u202aName'],
    ['bidi isolate', 'Unsafe\u2066Name'],
    ['lone surrogate', 'Unsafe\ud800Name'],
  ])('falls back to username when the Discord display name contains %s', (_label, displayName) => {
    expect(deriveDiscordPublicDisplayName({
      username: ' safe_fallback ',
      displayName,
      avatarHash: null,
    })).toBe('safe_fallback');
  });

  it('fails closed when neither Discord name can be projected safely', () => {
    expect(() => deriveDiscordPublicDisplayName({
      username: '\u202e',
      displayName: '\n',
      avatarHash: null,
    })).toThrow();
  });

  it('preserves emoji ZWJ sequences and enforces the UTF-16 limit', () => {
    const family = '\ud83d\udc69\u200d\ud83d\udc69\u200d\ud83d\udc67\u200d\ud83d\udc66';
    expect(deriveDiscordPublicDisplayName({
      username: 'fallback',
      displayName: ` ${family} `,
      avatarHash: null,
    })).toBe(family);
    expect(discordPublicDisplayNameSchema.safeParse('\ud83d\ude00'.repeat(50)).success).toBe(true);
    expect(discordPublicDisplayNameSchema.safeParse(`${'a'.repeat(99)}\ud83d\ude00`).success)
      .toBe(false);
  });
});
