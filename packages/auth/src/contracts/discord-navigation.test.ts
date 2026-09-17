import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  AUTH_RETURN_TO_MAX_CHARS,
  AUTH_RETURN_TO_MAX_HASH_CHARS,
  AUTH_RETURN_TO_MAX_PATHNAME_CHARS,
  AUTH_RETURN_TO_MAX_SEARCH_CHARS,
  DISCORD_AUTH_START_SCHEMA_VERSION,
  authReturnToPathSchema,
  decodeDiscordAuthStartRequest,
  decodeDiscordAuthStartResponse,
  encodeDiscordAuthStartRequest,
  encodeDiscordAuthStartResponse,
  normalizeAuthReturnTo,
  normalizeAuthReturnToLocation,
} from './discord-navigation';
import { DAOYUAN_WIKI_LEGAL_VERSION } from './legal';

describe('browser-safe Discord auth navigation', () => {
  it.each([
    ['/', '/'],
    ['/v52?tab=profile#settings', '/v52?tab=profile#settings'],
    [
      '/workshop/review/submissions/01890d57-02d8-7cc1-98a1-123456789a01?section=entry&entryId=entry%3Asnow',
      '/workshop/review/submissions/01890d57-02d8-7cc1-98a1-123456789a01?section=entry&entryId=entry%3Asnow',
    ],
    ['/workshop/admin/packages/01890d57-02d8-7cc1-98a1-123456789a02', '/workshop/admin/packages/01890d57-02d8-7cc1-98a1-123456789a02'],
    ['/workshop/admin/../review', '/workshop/review'],
  ])('canonicalizes the same-origin path %s', (input, expected) => {
    expect(normalizeAuthReturnTo(input, 'https://daoyuan.example')).toBe(expected);
  });

  it('preserves pathname, search, and hash from a browser location', () => {
    expect(normalizeAuthReturnToLocation({
      pathname: '/workshop/drafts/draft-1/entries',
      search: '?entry=entry-1&focus=editor',
      hash: '#line-12',
    })).toBe('/workshop/drafts/draft-1/entries?entry=entry-1&focus=editor#line-12');
    expect(normalizeAuthReturnToLocation({
      pathname: '/workshop',
      search: 'query=snow',
      hash: '',
    })).toBeNull();
  });

  it.each([
    null,
    '',
    'workshop/review',
    '//evil.example/workshop/review',
    'https://evil.example/workshop/review',
    '/\\evil.example/workshop/review',
    '/workshop/review\\evil',
    `/${'p'.repeat(AUTH_RETURN_TO_MAX_PATHNAME_CHARS)}`,
    `/workshop/review?query=${'q'.repeat(AUTH_RETURN_TO_MAX_SEARCH_CHARS)}`,
    `/workshop/review#${'h'.repeat(AUTH_RETURN_TO_MAX_HASH_CHARS)}`,
    `/workshop/review?query=${'q'.repeat(AUTH_RETURN_TO_MAX_CHARS)}`,
  ])('rejects unsafe or oversized return path %s', (input) => {
    expect(normalizeAuthReturnTo(input, 'https://daoyuan.example')).toBeNull();
    expect(authReturnToPathSchema.safeParse(input).success).toBe(false);
  });

  it.each([
    'https://daoyuan.example/',
    'https://user@daoyuan.example',
    'https://daoyuan.example/path',
    'javascript:alert(1)',
  ])('rejects a non-canonical auth origin %s', (origin) => {
    expect(normalizeAuthReturnTo('/workshop/review', origin)).toBeNull();
  });

  it('encodes one explicit current-version consent request', () => {
    const returnTo = '/workshop/admin/publishers/pub_v1_example?role=admin&name=道渊#roles';
    const normalizedReturnTo = normalizeAuthReturnTo(returnTo);
    if (normalizedReturnTo === null) throw new TypeError('Expected a valid return path');
    const request = encodeDiscordAuthStartRequest({
      surface: 'prompt',
      mode: 'redirect',
      returnTo: normalizedReturnTo,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
    expect(request).toEqual({
      schemaVersion: DISCORD_AUTH_START_SCHEMA_VERSION,
      data: {
        surface: 'prompt',
        mode: 'redirect',
        returnTo: normalizedReturnTo,
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      },
    });
    expect(decodeDiscordAuthStartRequest(request)).toEqual(request.data);
    const response = encodeDiscordAuthStartResponse({
      authorizeUrl: 'https://discord.com/oauth2/authorize?state=current',
    });
    expect(decodeDiscordAuthStartResponse(response)).toEqual(response.data);
  });

  it('validates request identity and embedded popup coupling', () => {
    const requestId = 'a'.repeat(32);
    expect(encodeDiscordAuthStartRequest({
      surface: 'embed',
      mode: 'popup',
      returnTo: '/embed/v52/characters/example',
      requestId,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    }).data.requestId).toBe(requestId);
    expect(() => encodeDiscordAuthStartRequest({
      surface: 'embed',
      mode: 'redirect',
      returnTo: '/embed/v52/characters/example',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    })).toThrow();
    expect(() => encodeDiscordAuthStartRequest({
      surface: 'prompt',
      mode: 'popup',
      returnTo: '/v52',
      requestId: 'short',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    })).toThrow();
    expect(decodeDiscordAuthStartRequest({
      schemaVersion: DISCORD_AUTH_START_SCHEMA_VERSION,
      data: {
        surface: 'prompt',
        mode: 'popup',
        returnTo: '/v52',
        legalVersion: '2026-01-01',
      },
    })).toBeNull();
  });
});

describe('frozen Discord auth start bytes', () => {
  const FROZEN_REQUEST_ID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

  it('pins the shipped v1 start-request and start-response bytes', () => {
    // The start envelope has shipped only schemaVersion 1; freezing its bytes
    // keeps request/response field additions from rejecting in-flight pages.
    expect(decodeFrozenBytes(
      { decode: decodeDiscordAuthStartRequest },
      '{"schemaVersion":1,"data":{"surface":"embed","mode":"popup","returnTo":"/embed/v52/characters/example","requestId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","legalVersion":"2026-08-28"}}',
    )).toEqual({
      surface: 'embed',
      mode: 'popup',
      returnTo: '/embed/v52/characters/example',
      requestId: FROZEN_REQUEST_ID,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });

    expect(decodeFrozenBytes(
      { decode: decodeDiscordAuthStartResponse },
      '{"schemaVersion":1,"data":{"authorizeUrl":"https://discord.com/oauth2/authorize?state=frozen"}}',
    )).toEqual({ authorizeUrl: 'https://discord.com/oauth2/authorize?state=frozen' });
  });

  it('rejects future-version start envelopes', () => {
    expect(decodeDiscordAuthStartRequest({
      schemaVersion: DISCORD_AUTH_START_SCHEMA_VERSION + 1,
      data: {
        surface: 'embed',
        mode: 'popup',
        returnTo: '/embed/v52',
        requestId: FROZEN_REQUEST_ID,
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      },
    })).toBeNull();
    expect(decodeDiscordAuthStartResponse({
      schemaVersion: DISCORD_AUTH_START_SCHEMA_VERSION + 1,
      data: { authorizeUrl: 'https://discord.com/oauth2/authorize' },
    })).toBeNull();
  });
});
