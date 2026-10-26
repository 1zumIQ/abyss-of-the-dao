import { describe, expect, it } from 'vitest';

import { normalizeOrigin, parseBrowserOriginHeader, parseOriginList } from '@daoyuan/http/origins';

describe('parseBrowserOriginHeader', () => {
  it('accepts bare browser origins', () => {
    expect(parseBrowserOriginHeader('https://example.test')).toBe('https://example.test');
    expect(parseBrowserOriginHeader('http://127.0.0.1:3000')).toBe('http://127.0.0.1:3000');
  });

  it('rejects missing, opaque, pathful, and invalid values', () => {
    expect(parseBrowserOriginHeader(null)).toBeNull();
    expect(parseBrowserOriginHeader('')).toBeNull();
    expect(parseBrowserOriginHeader('null')).toBeNull();
    expect(parseBrowserOriginHeader('https://example.test/path')).toBeNull();
    expect(parseBrowserOriginHeader('https://example.test?x=1')).toBeNull();
    expect(parseBrowserOriginHeader('not-a-url')).toBeNull();
  });
});

describe('configured origins', () => {
  it('normalizes values and lists to their origins', () => {
    expect(normalizeOrigin(' https://example.test/path?x=1 ')).toBe('https://example.test');
    expect(normalizeOrigin('not-a-url')).toBeUndefined();
    expect(parseOriginList('https://a.example/x, bad, https://a.example, https://b.example'))
      .toEqual(['https://a.example', 'https://b.example']);
  });
});
