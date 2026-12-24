import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import {
  AUTH_BROWSER_SCHEMA_VERSION,
  AUTH_POPUP_MESSAGE_TYPE,
  decodeAuthResultMessage,
  decodeAuthSessionBroadcast,
  decodeAuthSessionResponse,
  decodeEmbedBootstrapRequest,
  decodePendingAuthRedirect,
  encodeAuthResultChannelMessage,
  encodeAuthResultMessage,
  encodeAuthErrorResponse,
  encodeAuthSessionBroadcast,
  encodeAuthSessionResponse,
  encodePendingAuthRedirect,
  resolveAuthResultMessage,
  type AuthResultMessage,
} from './index';

describe('auth result messages', () => {
  it('encodes the current envelope and resolves its normalized data', () => {
    const encoded = encodeAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE,
      ok: true,
      surface: 'embed',
      grant: 'grant',
    });

    expect(encoded).toEqual({
      schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
      data: {
        type: AUTH_POPUP_MESSAGE_TYPE,
        ok: true,
        surface: 'embed',
        grant: 'grant',
      },
    });
    expect(resolveAuthResultMessage(encoded, 'embed')).toEqual(encoded.data);
  });

  it('rejects the retired :v1 popup type', () => {
    const legacyMessage = {
      type: 'daoyuan:discord-auth-result:v1',
      ok: false as const,
      error: 'failed' as const,
    };
    expect(decodeAuthResultMessage(legacyMessage)).toBeNull();
    expect(decodeAuthResultMessage({
      schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
      data: legacyMessage,
    })).toBeNull();
  });

  it.each([true, false])('retains an optional request ID on current popup results (ok=%s)', (ok) => {
    const message: AuthResultMessage = {
      type: AUTH_POPUP_MESSAGE_TYPE,
      surface: 'embed' as const,
      requestId: 'r'.repeat(32),
      ...(ok ? { ok: true as const, grant: 'grant' } : {
        ok: false as const, error: 'failed' as const,
      }),
    };
    const encoded = encodeAuthResultMessage(message);

    expect(encoded.schemaVersion).toBe(AUTH_BROWSER_SCHEMA_VERSION);
    expect(decodeAuthResultMessage(encoded)).toEqual(message);
    expect(decodeAuthResultMessage({
      ...encoded, data: { ...encoded.data, requestId: 'invalid' },
    })).toBeNull();
  });

  it('keeps the shipped result-channel bytes that older releases read', () => {
    expect(JSON.stringify(encodeAuthResultChannelMessage('a'.repeat(32), {
      type: AUTH_POPUP_MESSAGE_TYPE, ok: false, error: 'failed',
    }))).toBe('{"schemaVersion":2,"data":{"type":"auth-result","requestId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","message":{"type":"daoyuan:discord-auth-result","ok":false,"error":"failed"}}}');
  });

  it('does not downgrade a future result envelope through the bare legacy decoder', () => {
    expect(decodeAuthResultMessage({
      schemaVersion: 99,
      data: {},
      type: AUTH_POPUP_MESSAGE_TYPE,
      ok: false,
      error: 'failed',
    })).toBeNull();
  });

  it('reads the shipped v2 result bytes and rejects the retired flat bytes', () => {
    // Frozen bytes of the shipped v2 callback writers, which keep new required
    // fields from silently rejecting an in-flight sign-in. The flat pre-envelope
    // bytes were last written before Production c41e68ed5 (2026-07-17).
    expect(decodeFrozenBytes({ decode: decodeAuthResultMessage }, '{"schemaVersion":2,"data":{"type":"daoyuan:discord-auth-result","ok":true,"surface":"embed","grant":"grant"}}')).toEqual({
      type: AUTH_POPUP_MESSAGE_TYPE,
      ok: true,
      surface: 'embed',
      grant: 'grant',
    });
    expect(decodeFrozenBytes({ decode: decodeAuthResultMessage }, '{"type":"daoyuan:discord-auth-result","ok":true,"surface":"embed","grant":"grant"}')).toBeNull();
  });

  it('resolves a generic callback failure against the pending auth surface', () => {
    expect(resolveAuthResultMessage(encodeAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE,
      ok: false,
      error: 'failed',
    }), 'settings')).toEqual({
      type: AUTH_POPUP_MESSAGE_TYPE,
      ok: false,
      surface: 'settings',
      error: 'failed',
    });
  });

  it('rejects a callback result for a different pending surface', () => {
    expect(resolveAuthResultMessage(encodeAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE,
      ok: false,
      surface: 'prompt',
      error: 'failed',
    }), 'settings')).toBeNull();
  });

  it('requires successful results to carry their server-validated surface', () => {
    expect(decodeAuthResultMessage({
      schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
      data: { type: AUTH_POPUP_MESSAGE_TYPE, ok: true },
    })).toBeNull();
  });
});

describe('browser-safe auth session responses', () => {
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

  it('encodes a current envelope and decodes legacy bare data', () => {
    const encoded = encodeAuthSessionResponse(authenticated);

    expect(encoded).toEqual({
      schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
      data: authenticated,
    });
    expect(decodeAuthSessionResponse(encoded)).toEqual(authenticated);
    expect(decodeAuthSessionResponse({ authenticated: false, ignored: true })).toEqual({
      authenticated: false,
      reason: 'unknown',
    });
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

  it('strips unknown identity fields at decode and encode boundaries', () => {
    const unsafeSession = {
      ...authenticated,
      discordUserId: '1234567890',
      token: 'encrypted-session',
      profile: { ...authenticated.profile, id: '1234567890' },
    };

    expect(decodeAuthSessionResponse(unsafeSession)).toEqual(authenticated);
    expect(encodeAuthSessionResponse(unsafeSession)).toEqual({
      schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
      data: authenticated,
    });
  });

  it('rejects malformed and unknown-future envelopes', () => {
    expect(decodeAuthSessionResponse({
      schemaVersion: 99,
      data: { authenticated: false },
      authenticated: false,
    })).toBeNull();
    expect(decodeAuthSessionResponse({ authenticated: true })).toBeNull();
  });

  it('reads the shipped session response and broadcast bytes frozen at the current reader', () => {
    // Frozen bytes of the shipped session writers: the v2 envelope, the flat
    // pre-envelope copy without an unauthenticated reason, and the current
    // broadcast envelope. The flat v1 session-changed broadcast was last
    // written on the retired :v1 channel and is now rejected.
    expect(decodeFrozenBytes(
      { decode: decodeAuthSessionResponse },
      '{"schemaVersion":2,"data":{"authenticated":true,"profile":{"username":"dao","displayName":"道渊","avatarUrl":"/api/auth/discord/avatar"},"sessionKey":"aaaaaaaaaaaaaaaaaaaaaaaa","expiresAt":"2026-08-14T00:00:00.000Z"}}',
    )).toEqual(authenticated);
    expect(decodeFrozenBytes(
      { decode: decodeAuthSessionResponse },
      '{"authenticated":false}',
    )).toEqual({ authenticated: false, reason: 'unknown' });
    expect(decodeFrozenBytes(
      { decode: decodeAuthSessionBroadcast },
      '{"schemaVersion":1,"type":"session-changed"}',
    )).toBeNull();
    expect(decodeFrozenBytes(
      { decode: decodeAuthSessionBroadcast },
      '{"schemaVersion":2,"data":{"type":"session-changed"}}',
    )).toEqual({ type: 'session-changed' });
  });
});

describe('auth HTTP error envelopes', () => {
  it('keeps the shipped error envelope bytes', () => {
    const encoded = encodeAuthErrorResponse('INVALID_REQUEST');

    expect(encoded).toEqual({
      schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
      data: { error: 'INVALID_REQUEST' },
    });
    // No Auth client decodes this envelope; it classifies the HTTP status. The
    // served bytes stay the shipped ones.
    expect(JSON.stringify(encoded)).toBe('{"schemaVersion":2,"data":{"error":"INVALID_REQUEST"}}');
  });
});

describe('other browser auth envelopes', () => {
  it('decodes current redirect storage and rejects the retired flat shape', () => {
    const pending = { surface: 'prompt' as const, returnTo: '/v52?tab=profile' };
    const encoded = encodePendingAuthRedirect(pending);

    expect(decodePendingAuthRedirect(encoded)).toEqual(pending);
    expect(decodePendingAuthRedirect(pending)).toBeNull();
    expect(decodePendingAuthRedirect({
      ...encoded,
      schemaVersion: 99,
      surface: pending.surface,
      returnTo: pending.returnTo,
    })).toBeNull();
  });

  it('decodes current session broadcasts and rejects the retired flat v1 broadcast', () => {
    const encoded = encodeAuthSessionBroadcast();

    expect(decodeAuthSessionBroadcast(encoded)).toEqual({ type: 'session-changed' });
    expect(decodeAuthSessionBroadcast({ schemaVersion: 1, type: 'session-changed' })).toBeNull();
    expect(decodeAuthSessionBroadcast({ schemaVersion: 99, type: 'session-changed' })).toBeNull();
  });

  it('normalizes current and legacy embed bootstrap requests', () => {
    const encoded = { schemaVersion: AUTH_BROWSER_SCHEMA_VERSION, data: { grant: 'opaque_grant' } };

    expect(decodeEmbedBootstrapRequest(encoded)).toEqual({ grant: 'opaque_grant' });
    expect(decodeEmbedBootstrapRequest({ grant: 'opaque_grant', extra: true })).toEqual({
      grant: 'opaque_grant',
    });
    expect(decodeEmbedBootstrapRequest({
      ...encoded,
      schemaVersion: 99,
      grant: 'legacy-looking-grant',
    })).toBeNull();
  });
});
