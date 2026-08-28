import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  encodeDiscordAuthStartRequest,
} from '@daoyuan/auth/contracts';
import { describe, expect, it } from 'vitest';
import {
  parseDiscordOAuthAttemptStartRequest,
  parseDiscordOAuthStartRequest,
} from './start-request';

const ORIGIN = 'https://daoyuan.example';
const REQUEST_ID = 'r'.repeat(32);
const ATTEMPT_ID = 'a'.repeat(32);

function jsonRequest(
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(`${ORIGIN}/api/auth/discord/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

describe('Discord OAuth start request', () => {
  it('accepts only current-version popup and redirect consent actions', async () => {
    const popup = encodeDiscordAuthStartRequest({
      surface: 'embed',
      mode: 'popup',
      returnTo: '/embed/applause',
      requestId: REQUEST_ID,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
    const redirect = encodeDiscordAuthStartRequest({
      surface: 'settings',
      mode: 'redirect',
      returnTo: '/v52?tab=settings',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });

    await expect(parseDiscordOAuthStartRequest(jsonRequest(popup), ORIGIN))
      .resolves.toEqual(popup.data);
    await expect(parseDiscordOAuthStartRequest(jsonRequest(redirect), ORIGIN))
      .resolves.toEqual(redirect.data);
  });

  it('rejects bare, old-version, extended, compressed, and oversized actions', async () => {
    const current = encodeDiscordAuthStartRequest({
      surface: 'settings',
      mode: 'redirect',
      returnTo: '/v52',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
    await expect(parseDiscordOAuthStartRequest(jsonRequest(current.data), ORIGIN))
      .resolves.toBeNull();
    await expect(parseDiscordOAuthStartRequest(jsonRequest({
      ...current,
      data: { ...current.data, legalVersion: '2026-01-01' },
    }), ORIGIN)).resolves.toBeNull();
    await expect(parseDiscordOAuthStartRequest(jsonRequest({
      ...current,
      data: { ...current.data, extra: true },
    }), ORIGIN)).resolves.toBeNull();
    await expect(parseDiscordOAuthStartRequest(jsonRequest(current, {
      'Content-Encoding': 'gzip',
    }), ORIGIN)).resolves.toBeNull();
    await expect(parseDiscordOAuthStartRequest(jsonRequest(current, {
      'Content-Length': '5000',
    }), ORIGIN)).resolves.toBeNull();
  });

  it('accepts only one-time external and DPoP attempt GETs', () => {
    expect(parseDiscordOAuthAttemptStartRequest(new URLSearchParams({
      surface: 'embed',
      mode: 'external',
      returnTo: '/workshop/configurations?tavernSurface=1',
      attemptId: ATTEMPT_ID,
    }), ORIGIN)).toEqual({
      surface: 'embed',
      mode: 'external',
      returnTo: '/workshop/configurations?tavernSurface=1',
      attemptId: ATTEMPT_ID,
    });
    expect(parseDiscordOAuthAttemptStartRequest(new URLSearchParams({
      mode: 'dpop',
      attemptId: ATTEMPT_ID,
    }), ORIGIN)).toEqual({ mode: 'dpop', attemptId: ATTEMPT_ID });
  });

  it('rejects direct ordinary GETs, public version assertions, and duplicate attempts', () => {
    expect(parseDiscordOAuthAttemptStartRequest(new URLSearchParams({
      surface: 'settings',
      mode: 'redirect',
      returnTo: '/v52',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    }), ORIGIN)).toBeNull();
    expect(parseDiscordOAuthAttemptStartRequest(new URLSearchParams({
      mode: 'dpop',
      attemptId: ATTEMPT_ID,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    }), ORIGIN)).toBeNull();
    const duplicate = new URLSearchParams({
      mode: 'external',
      surface: 'embed',
      returnTo: '/embed/applause',
      attemptId: ATTEMPT_ID,
    });
    duplicate.append('attemptId', ATTEMPT_ID);
    expect(parseDiscordOAuthAttemptStartRequest(duplicate, ORIGIN)).toBeNull();
  });
});
