import { describe, expect, it } from 'vitest';

import { canonicalHttpsUrl, isCanonicalWorkshopPrivateObjectUrl } from './object-url';

describe('canonical object URLs', () => {
  it.each([
    'https://objects.example/packages/a.webp',
    'https://objects.example/a.webp?download=1',
    'https://objects.example:8443/',
  ])('parses %s', (value) => {
    expect(canonicalHttpsUrl(value)?.href).toBe(value);
  });

  it.each([
    'http://objects.example/a.webp',
    'https://user@objects.example/a.webp',
    'https://user:secret@objects.example/a.webp',
    'https://objects.example/a.webp#part',
    'https://objects.example',
    'https://OBJECTS.example/a.webp',
    'https://objects.example/x/../a.webp',
    'https://objects.example:443/a.webp',
    'not a URL',
  ])('refuses %s', (value) => {
    expect(canonicalHttpsUrl(value)).toBeNull();
  });

  it('matches a private object only by its complete pathname', () => {
    const pathname = 'packages/a/artifact.dymod';
    expect(isCanonicalWorkshopPrivateObjectUrl(`https://objects.example/bucket/${pathname}`, pathname)).toBe(true);
    expect(isCanonicalWorkshopPrivateObjectUrl(`https://objects.example/${pathname}`, pathname)).toBe(true);
    expect(isCanonicalWorkshopPrivateObjectUrl(`https://objects.example/other-${pathname}`, pathname)).toBe(false);
    expect(isCanonicalWorkshopPrivateObjectUrl(`https://objects.example/${pathname}?signature=1`, pathname)).toBe(false);
  });
});
