import {
  AUTH_POPUP_MESSAGE_TYPE,
  isAuthResultChannelMessage,
  isAuthResultMessage,
  isAuthSessionResponse,
  resolveAuthResultMessage,
} from './index';

describe('auth result messages', () => {
  it('resolves a generic callback failure against the pending auth surface', () => {
    expect(resolveAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE,
      ok: false,
      error: 'failed',
    }, 'settings')).toEqual({
      type: AUTH_POPUP_MESSAGE_TYPE,
      ok: false,
      surface: 'settings',
      error: 'failed',
    });
  });

  it('rejects a callback result for a different pending surface', () => {
    expect(resolveAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE,
      ok: false,
      surface: 'prompt',
      error: 'failed',
    }, 'settings')).toBeNull();
  });

  it('requires successful results to carry their server-validated surface', () => {
    expect(isAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE,
      ok: true,
    })).toBe(false);
  });

  it('validates a one-time result channel envelope by request id', () => {
    expect(isAuthResultChannelMessage({
      schemaVersion: 1,
      type: 'auth-result',
      requestId: 'a'.repeat(32),
      message: {
        type: AUTH_POPUP_MESSAGE_TYPE,
        ok: true,
        surface: 'embed',
        grant: 'grant',
      },
    })).toBe(true);
    expect(isAuthResultChannelMessage({
      schemaVersion: 1,
      type: 'auth-result',
      requestId: 'wrong request id',
      message: {
        type: AUTH_POPUP_MESSAGE_TYPE,
        ok: true,
        surface: 'embed',
        grant: 'grant',
      },
    })).toBe(false);
  });
});

describe('browser-safe auth session responses', () => {
  const authenticated = {
    authenticated: true,
    profile: {
      username: 'dao',
      displayName: '道渊',
      avatarUrl: '/api/auth/discord/avatar',
    },
    sessionKey: 'a'.repeat(24),
    expiresAt: '2026-08-14T00:00:00.000Z',
  } as const;

  it('accepts the exact public session DTO', () => {
    expect(isAuthSessionResponse({ authenticated: false })).toBe(true);
    expect(isAuthSessionResponse(authenticated)).toBe(true);
  });

  it.each([
    { ...authenticated, subject: '1234567890' },
    { ...authenticated, discordUserId: '1234567890' },
    { ...authenticated, token: 'encrypted-session' },
    { ...authenticated, profile: { ...authenticated.profile, id: '1234567890' } },
  ])('rejects server identity or token fields %#', (value) => {
    expect(isAuthSessionResponse(value)).toBe(false);
  });
});
