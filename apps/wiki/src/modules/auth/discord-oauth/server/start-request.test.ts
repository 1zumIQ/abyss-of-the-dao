import { describe, expect, it } from 'vitest';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { parseDiscordOAuthStartRequest } from './start-request';

const ORIGIN = 'https://daoyuan.example';
const REQUEST_ID = 'r'.repeat(32);
const ATTEMPT_ID = 'a'.repeat(32);

function params(value: Record<string, string>): URLSearchParams {
  return new URLSearchParams({
    legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    ...value,
  });
}

describe('Discord OAuth start request', () => {
  it('preserves the existing popup and redirect contracts', () => {
    expect(parseDiscordOAuthStartRequest(params({
      surface: 'embed',
      mode: 'popup',
      returnTo: '/embed/applause',
      requestId: REQUEST_ID,
    }), ORIGIN)).toEqual({
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      surface: 'embed',
      mode: 'popup',
      returnTo: '/embed/applause',
      requestId: REQUEST_ID,
    });
    expect(parseDiscordOAuthStartRequest(params({
      surface: 'settings',
      mode: 'redirect',
      returnTo: '/v52?tab=settings',
    }), ORIGIN)).toEqual({
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      surface: 'settings',
      mode: 'redirect',
      returnTo: '/v52?tab=settings',
    });
  });

  it('accepts only an external embed attempt without a popup request ID', () => {
    expect(parseDiscordOAuthStartRequest(params({
      surface: 'embed',
      mode: 'external',
      returnTo: '/embed/v52/characters/example',
      attemptId: ATTEMPT_ID,
    }), ORIGIN)).toEqual({
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      surface: 'embed',
      mode: 'external',
      returnTo: '/embed/v52/characters/example',
      attemptId: ATTEMPT_ID,
    });
    expect(parseDiscordOAuthStartRequest(params({
      surface: 'settings',
      mode: 'external',
      returnTo: '/embed/applause',
      attemptId: ATTEMPT_ID,
    }), ORIGIN)).toBeNull();
    expect(parseDiscordOAuthStartRequest(params({
      surface: 'embed',
      mode: 'external',
      returnTo: '/v52',
      attemptId: ATTEMPT_ID,
    }), ORIGIN)).toBeNull();
    expect(parseDiscordOAuthStartRequest(params({
      surface: 'embed',
      mode: 'external',
      returnTo: '/embed/applause',
      attemptId: ATTEMPT_ID,
      requestId: REQUEST_ID,
    }), ORIGIN)).toBeNull();
  });

  it('accepts a DPoP start only by its opaque attempt ID', () => {
    expect(parseDiscordOAuthStartRequest(params({
      mode: 'dpop',
      attemptId: ATTEMPT_ID,
    }), ORIGIN)).toEqual({
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      mode: 'dpop',
      attemptId: ATTEMPT_ID,
    });
    expect(parseDiscordOAuthStartRequest(params({
      mode: 'dpop',
      attemptId: ATTEMPT_ID,
      scope: 'admin',
    }), ORIGIN)).toBeNull();
    expect(parseDiscordOAuthStartRequest(params({
      mode: 'dpop',
      attemptId: ATTEMPT_ID,
      surface: 'embed',
    }), ORIGIN)).toBeNull();
  });

  it('rejects duplicate and unknown query fields', () => {
    const duplicate = params({
      surface: 'embed',
      mode: 'external',
      returnTo: '/embed/applause',
      attemptId: ATTEMPT_ID,
    });
    duplicate.append('attemptId', ATTEMPT_ID);
    expect(parseDiscordOAuthStartRequest(duplicate, ORIGIN)).toBeNull();

    const extra = params({
      surface: 'settings',
      mode: 'popup',
      returnTo: '/v52',
      extra: '1',
    });
    expect(parseDiscordOAuthStartRequest(extra, ORIGIN)).toBeNull();
  });

  it('requires one exact current legal version', () => {
    expect(parseDiscordOAuthStartRequest(new URLSearchParams({
      surface: 'settings',
      mode: 'redirect',
      returnTo: '/v52',
    }), ORIGIN)).toBeNull();
    expect(parseDiscordOAuthStartRequest(params({
      legalVersion: '2026-01-01',
      surface: 'settings',
      mode: 'redirect',
      returnTo: '/v52',
    }), ORIGIN)).toBeNull();
    const duplicate = params({
      surface: 'settings',
      mode: 'redirect',
      returnTo: '/v52',
    });
    duplicate.append('legalVersion', DAOYUAN_WIKI_LEGAL_VERSION);
    expect(parseDiscordOAuthStartRequest(duplicate, ORIGIN)).toBeNull();
  });
});
