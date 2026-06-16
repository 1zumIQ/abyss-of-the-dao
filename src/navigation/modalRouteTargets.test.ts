import { cleanModalRoutePath, resolveScopedModalRoute } from './modalRouteTargets';

describe('modal route targets', () => {
  it('resolves ordinary gallery character paths through the root intercepted modal route', () => {
    expect(resolveScopedModalRoute('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?share=x#frag', undefined)).toEqual({
      href: '/(.)v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0#frag',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0#frag',
    });
  });

  it('resolves changelog character paths through the changelog scoped modal route', () => {
    expect(resolveScopedModalRoute('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?modalVersion=v49', 'changelog')).toEqual({
      href: '/changelog/(..)v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
  });

  it('leaves non-character modal paths canonical after cleaning query params', () => {
    expect(resolveScopedModalRoute('/v51?foo=bar#top', undefined)).toEqual({
      href: '/v51#top',
    });
    expect(cleanModalRoutePath('/v51/characters/%E6%9E%97?foo=bar#bio')).toBe('/v51/characters/%E6%9E%97#bio');
  });
});
