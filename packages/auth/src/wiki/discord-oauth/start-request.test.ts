import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  encodeDiscordAuthStartRequest,
} from '@daoyuan/auth/contracts';
import { describe, expect, it } from 'vitest';
import {
  parseDiscordOAuthAttemptStartRequest,
  parseDiscordOAuthStartRequest,
} from './start-request';
import { runPromise } from '@daoyuan/effect-kit/run';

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

function formRequest(body: string, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}/api/auth/discord/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body,
  });
}

const FORM_REQUEST = encodeDiscordAuthStartRequest({
  surface: 'settings',
  mode: 'popup',
  returnTo: '/v52?tab=settings',
  requestId: REQUEST_ID,
  legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
});

function formBody(body: unknown): string {
  return new URLSearchParams({ request: JSON.stringify(body) }).toString();
}

describe('Discord OAuth start request', () => {
  it('accepts a single native form field carrying the existing request envelope', async () => {
    await expect(runPromise(parseDiscordOAuthStartRequest(formRequest(formBody(FORM_REQUEST), {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
    }), ORIGIN))).resolves.toEqual(FORM_REQUEST.data);
  });

  it('requires a request ID for form popups while preserving JSON popup compatibility', async () => {
    const unbound = { ...FORM_REQUEST, data: { ...FORM_REQUEST.data, requestId: undefined } };
    await expect(runPromise(parseDiscordOAuthStartRequest(formRequest(formBody(unbound)), ORIGIN)))
      .resolves.toBeNull();
    await expect(runPromise(parseDiscordOAuthStartRequest(jsonRequest(unbound), ORIGIN)))
      .resolves.toMatchObject({ mode: 'popup', surface: 'settings' });
    const redirect = { ...unbound, data: { ...unbound.data, mode: 'redirect' } };
    await expect(runPromise(parseDiscordOAuthStartRequest(formRequest(formBody(redirect)), ORIGIN)))
      .resolves.toMatchObject({ mode: 'redirect', surface: 'settings' });
  });

  it.each([
    ['duplicate field', `${formBody(FORM_REQUEST)}&${formBody(FORM_REQUEST)}`],
    ['unknown field', `${formBody(FORM_REQUEST)}&extra=1`],
    ['missing field', 'extra=1'],
    ['invalid JSON', 'request=%7B'],
    ['malformed escape', `${formBody(FORM_REQUEST)}%`],
    ['invalid UTF-8', `${formBody(FORM_REQUEST)}%FF`],
    ['unknown version', formBody({ ...FORM_REQUEST, schemaVersion: 99 })],
    ['missing consent', formBody({ ...FORM_REQUEST, data: { ...FORM_REQUEST.data, legalVersion: undefined } })],
    ['stale consent', formBody({ ...FORM_REQUEST, data: { ...FORM_REQUEST.data, legalVersion: '2026-01-01' } })],
    ['foreign return path', formBody({ ...FORM_REQUEST, data: { ...FORM_REQUEST.data, returnTo: 'https://other.example/' } })],
    ['oversized encoded bytes', `${'&'.repeat(12_296)}${formBody(FORM_REQUEST)}`],
    ['oversized decoded bytes', new URLSearchParams({ request: JSON.stringify(FORM_REQUEST).padEnd(4_097) }).toString()],
  ])('rejects native forms with %s', async (_reason, body) => {
    await expect(runPromise(parseDiscordOAuthStartRequest(formRequest(body), ORIGIN))).resolves.toBeNull();
  });

  it.each<Record<string, string>>([
    { 'Content-Encoding': 'gzip' },
    { 'Content-Length': '13000' },
    { 'Content-Type': 'application/x-www-form-urlencoded;charset=iso-8859-1' },
  ])('rejects unsupported or oversized form representations: %j', async (headers) => {
    await expect(runPromise(parseDiscordOAuthStartRequest(formRequest(formBody(FORM_REQUEST), headers), ORIGIN)))
      .resolves.toBeNull();
  });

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

    await expect(runPromise(parseDiscordOAuthStartRequest(jsonRequest(popup), ORIGIN)))
      .resolves.toEqual(popup.data);
    await expect(runPromise(parseDiscordOAuthStartRequest(jsonRequest(redirect), ORIGIN)))
      .resolves.toEqual(redirect.data);
  });

  it('rejects bare, old-version, extended, compressed, and oversized actions', async () => {
    const current = encodeDiscordAuthStartRequest({
      surface: 'settings',
      mode: 'redirect',
      returnTo: '/v52',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
    await expect(runPromise(parseDiscordOAuthStartRequest(jsonRequest(current.data), ORIGIN)))
      .resolves.toBeNull();
    await expect(runPromise(parseDiscordOAuthStartRequest(jsonRequest({
      ...current,
      data: { ...current.data, legalVersion: '2026-01-01' },
    }), ORIGIN))).resolves.toBeNull();
    await expect(runPromise(parseDiscordOAuthStartRequest(jsonRequest({
      ...current,
      data: { ...current.data, extra: true },
    }), ORIGIN))).resolves.toBeNull();
    await expect(runPromise(parseDiscordOAuthStartRequest(jsonRequest(current, {
      'Content-Encoding': 'gzip',
    }), ORIGIN))).resolves.toBeNull();
    await expect(runPromise(parseDiscordOAuthStartRequest(jsonRequest(current, {
      'Content-Length': '5000',
    }), ORIGIN))).resolves.toBeNull();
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
