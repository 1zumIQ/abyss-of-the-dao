import { describe, expect, it } from 'vitest';

import { matchesIfNoneMatch } from './if-none-match';

describe('If-None-Match weak comparison', () => {
  it('matches equivalent opaque tags regardless of the weak indicator on either side', () => {
    expect(matchesIfNoneMatch('"v1"', '"v1"')).toBe(true);
    expect(matchesIfNoneMatch('W/"v1"', '"v1"')).toBe(true);
    expect(matchesIfNoneMatch('W/"v1"', 'W/"v1"')).toBe(true);
    expect(matchesIfNoneMatch('"v1"', 'W/"v1"')).toBe(true);
  });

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
