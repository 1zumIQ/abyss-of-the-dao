import { describe, expect, it } from 'vitest';

import {
  buildAuthAttemptStartUrl,
  parseAuthAttemptStart,
  readAuthAttemptStartUrl,
  type AuthAttemptStart,
} from './attempt-start';

const ORIGIN = 'https://wiki.example';
const attemptId = 'a'.repeat(32);
const STARTS: readonly AuthAttemptStart[] = [
  { mode: 'dpop', attemptId },
  { surface: 'embed', mode: 'external', returnTo: '/workshop/configurations?a=1&b=2#details', attemptId },
];

describe('bound attempt start URL', () => {
  it.each(STARTS)('reads back the $mode start it built, in any parameter order', (start) => {
    const href = buildAuthAttemptStartUrl(ORIGIN, start);
    expect(readAuthAttemptStartUrl(href, ORIGIN)).toEqual(start);
    const reversed = new URL(href);
    reversed.search = new URLSearchParams([...reversed.searchParams].reverse()).toString();
    expect(readAuthAttemptStartUrl(reversed.toString(), ORIGIN)).toEqual(start);
  });

  it.each(STARTS)('refuses another origin, path, credential, fragment or parameter set for $mode', (start) => {
    const href = buildAuthAttemptStartUrl(ORIGIN, start);
    for (const changed of [
      href.replace(ORIGIN, 'https://evil.example'),
      href.replace('/start', '/callback'),
      href.replace('https://', 'https://user:secret@'),
      `${href}#fragment`,
      `${href}&extra=1`,
      `${href}&attemptId=${attemptId}`,
      `${href}&mode=${start.mode}`,
      href.replace(attemptId, 'short'),
      'not a URL',
    ]) expect(readAuthAttemptStartUrl(changed, ORIGIN), changed).toBeNull();
  });

  it('refuses a repeated return path even when the reader canonicalizes it', () => {
    const params = new URL(buildAuthAttemptStartUrl(ORIGIN, STARTS[1]!)).searchParams;
    expect(parseAuthAttemptStart(params, () => '/embed/applause'))
      .toEqual({ ...STARTS[1], returnTo: '/embed/applause' });
    expect(parseAuthAttemptStart(params, () => null)).toBeNull();
    params.append('returnTo', '/embed/applause');
    expect(parseAuthAttemptStart(params, () => '/embed/applause')).toBeNull();
  });
});
