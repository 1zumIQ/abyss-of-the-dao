import { describe, expect, it } from 'vitest';

import {
  AUTH_RETURN_TO_MAX_CHARS,
  AUTH_RETURN_TO_MAX_HASH_CHARS,
  AUTH_RETURN_TO_MAX_PATHNAME_CHARS,
  AUTH_RETURN_TO_MAX_SEARCH_CHARS,
  authReturnToPathSchema,
  createDiscordAuthStartPath,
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

  it('encodes one returnTo query layer without changing its path semantics', () => {
    const returnTo = '/workshop/admin/publishers/pub_v1_example?role=admin&name=道渊#roles';
    const normalizedReturnTo = normalizeAuthReturnTo(returnTo);
    if (normalizedReturnTo === null) throw new TypeError('Expected a valid return path');
    const path = createDiscordAuthStartPath({
      surface: 'prompt',
      mode: 'redirect',
      returnTo: normalizedReturnTo,
    });
    const url = new URL(path, 'https://daoyuan.example');

    expect(url.pathname).toBe('/api/auth/discord/start');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      surface: 'prompt',
      mode: 'redirect',
      returnTo: normalizedReturnTo,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
    expect(normalizeAuthReturnTo(url.searchParams.get('returnTo')))
      .toBe(normalizedReturnTo);
  });

  it('validates request identity and embedded popup coupling', () => {
    const requestId = 'a'.repeat(32);
    expect(createDiscordAuthStartPath({
      surface: 'embed',
      mode: 'popup',
      returnTo: '/embed/v52/characters/example',
      requestId,
    })).toContain(`requestId=${requestId}`);
    expect(() => createDiscordAuthStartPath({
      surface: 'embed',
      mode: 'redirect',
      returnTo: '/embed/v52/characters/example',
    })).toThrow();
    expect(() => createDiscordAuthStartPath({
      surface: 'prompt',
      mode: 'popup',
      returnTo: '/v52',
      requestId: 'short',
    })).toThrow();
  });
});
