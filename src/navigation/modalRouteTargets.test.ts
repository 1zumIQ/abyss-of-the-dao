import { buildGalleryModalBackgroundSearch, cleanModalRoutePath, resolveScopedModalRoute } from './modalRouteTargets';

describe('modal route targets', () => {
  it('resolves ordinary gallery character paths through the root intercepted modal route', () => {
    expect(resolveScopedModalRoute('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?share=x#frag', { kind: 'gallery', backgroundVersion: 'v51' })).toEqual({
      href: '/v51/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0#frag',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0#frag',
    });

    expect(resolveScopedModalRoute('/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', { kind: 'gallery', backgroundVersion: 'v51' })).toEqual({
      href: '/v51/modal/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      displayPath: '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
  });

  it('keeps gallery background filters on hidden modal hrefs only', () => {
    expect(buildGalleryModalBackgroundSearch('?q=%E6%9E%97&gender=%E5%A5%B3&share=x&fragment=y')).toBe('?q=%E6%9E%97&gender=%E5%A5%B3');

    expect(resolveScopedModalRoute('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', {
      kind: 'gallery',
      backgroundVersion: 'v51',
      backgroundSearch: '?q=%E6%9E%97&gender=%E5%A5%B3&share=x&fragment=y',
    })).toEqual({
      href: '/v51/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=%E6%9E%97&gender=%E5%A5%B3',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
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
