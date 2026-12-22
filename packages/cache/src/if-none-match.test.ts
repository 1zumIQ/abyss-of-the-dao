import { describe, expect, it } from 'vitest';

import { matchesIfMatch, matchesIfNoneMatch } from '@daoyuan/cache/if-none-match';

describe('If-None-Match weak comparison', () => {
  it('matches when any listed entity-tag matches the current one', () => {
    expect(matchesIfNoneMatch('"other", W/"v1"', '"v1"')).toBe(true);
    expect(matchesIfNoneMatch('"other",\t"v1" , "third"', 'W/"v1"')).toBe(true);
  });

  it('does not match different opaque tags', () => {
    expect(matchesIfNoneMatch('"v2"', '"v1"')).toBe(false);
    expect(matchesIfNoneMatch('W/"v2"', 'W/"v1"')).toBe(false);
    expect(matchesIfNoneMatch('"other", W/"v2"', '"v1"')).toBe(false);
    expect(matchesIfNoneMatch('"V1"', '"v1"')).toBe(false);
  });

  it('treats a lone wildcard as matching any current representation', () => {
    expect(matchesIfNoneMatch('*', '"v1"')).toBe(true);
    expect(matchesIfNoneMatch(' * ', 'W/"v1"')).toBe(true);
    expect(matchesIfNoneMatch('*, "v1"', '"v1"')).toBe(false);
  });

  it('does not match an absent or malformed header', () => {
    expect(matchesIfNoneMatch(null, '"v1"')).toBe(false);
    expect(matchesIfNoneMatch('', '"v1"')).toBe(false);
    expect(matchesIfNoneMatch('v1', '"v1"')).toBe(false);
    expect(matchesIfNoneMatch('"v1', '"v1"')).toBe(false);
    expect(matchesIfNoneMatch('w/"v1"', '"v1"')).toBe(false);
    expect(matchesIfNoneMatch('"v 1"', '"v 1"')).toBe(false);
    expect(matchesIfNoneMatch('"v1",', '"v1"')).toBe(false);
    expect(matchesIfNoneMatch('"v1" "v2"', '"v1"')).toBe(false);
    expect(matchesIfNoneMatch('"v1", bogus', '"v1"')).toBe(false);
  });

  it('does not match listed tags against a malformed current ETag', () => {
    expect(matchesIfNoneMatch('v1', 'v1')).toBe(false);
    expect(matchesIfNoneMatch('"v1"', 'v1')).toBe(false);
    expect(matchesIfNoneMatch('"v1"', '"v1" ')).toBe(false);
    expect(matchesIfNoneMatch('"v1"', 'W/v1')).toBe(false);
  });
});

describe('If-Match strong comparison', () => {
  it('matches a listed strong tag or a wildcard', () => {
    expect(matchesIfMatch('"other", "v1"', '"v1"')).toBe(true);
    expect(matchesIfMatch('*', '"v1"')).toBe(true);
  });

  it('never matches a weak tag on either side', () => {
    expect(matchesIfMatch('W/"v1"', '"v1"')).toBe(false);
    expect(matchesIfMatch('"v1"', 'W/"v1"')).toBe(false);
    expect(matchesIfMatch('W/"v1"', 'W/"v1"')).toBe(false);
  });

  it('does not match another tag or a malformed list', () => {
    expect(matchesIfMatch('"v2"', '"v1"')).toBe(false);
    expect(matchesIfMatch('"v1", bogus', '"v1"')).toBe(false);
    expect(matchesIfMatch('', '"v1"')).toBe(false);
  });
});
