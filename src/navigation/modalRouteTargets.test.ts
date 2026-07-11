import {
  buildGalleryModalBackgroundSearch,
  cleanModalRoutePath,
  resolveScopedModalRoute,
  resolveScopedModalTarget,
  routeModalTargetKey,
  routeModalTargetLabel,
  routeModalTargetPath,
} from './modalRouteTargets';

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
    expect(buildGalleryModalBackgroundSearch('?q=%E6%9E%97&gender=%E5%A5%B3&sort=ranked&share=x&fragment=y')).toBe('?q=%E6%9E%97&gender=%E5%A5%B3&sort=ranked');

    expect(resolveScopedModalRoute('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', {
      kind: 'gallery',
      backgroundVersion: 'v51',
      backgroundSearch: '?q=%E6%9E%97&gender=%E5%A5%B3&share=x&fragment=y',
    })).toEqual({
      href: '/v51/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=%E6%9E%97&gender=%E5%A5%B3',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
  });

  it('preserves portrait only in visible character display paths', () => {
    expect(resolveScopedModalRoute('/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female&share=x#portrait', {
      kind: 'gallery',
      backgroundVersion: 'v52',
      backgroundSearch: '?q=%E9%9F%A9&portrait=female',
    })).toEqual({
      href: '/v52/modal/v52/characters/%E9%9F%A9%E7%AB%8B?q=%E9%9F%A9#portrait',
      displayPath: '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female#portrait',
    });

    expect(resolveScopedModalRoute('/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=dragon', {
      kind: 'gallery',
      backgroundVersion: 'v52',
    })).toEqual({
      href: '/v52/modal/v52/characters/%E9%9F%A9%E7%AB%8B',
      displayPath: '/v52/characters/%E9%9F%A9%E7%AB%8B',
    });
  });

  it('resolves changelog character paths through the changelog scoped modal route', () => {
    expect(resolveScopedModalRoute('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?modalVersion=v49', 'changelog')).toEqual({
      href: '/changelog/(..)v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
    expect(resolveScopedModalRoute('/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female&modalVersion=v51', 'changelog')).toEqual({
      href: '/changelog/(..)v52/characters/%E9%9F%A9%E7%AB%8B',
      displayPath: '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female',
    });
  });

  it('builds typed character modal targets without changing existing route shapes', () => {
    const target = {
      kind: 'character' as const,
      version: 'v51' as const,
      name: '林若悠',
    };

    expect(routeModalTargetPath(target)).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(routeModalTargetKey(target)).toBe('character:v51:%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(routeModalTargetLabel(target)).toBe('正在打开人物详情');
    expect(resolveScopedModalTarget(target, {
      kind: 'gallery',
      backgroundVersion: 'v49',
      backgroundSearch: '?q=%E6%9E%97&share=x',
    })).toEqual({
      href: '/v49/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=%E6%9E%97',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
  });

  it('builds typed lore modal targets and resolves gallery scoped hrefs', () => {
    const target = {
      kind: 'lore' as const,
      version: 'v51' as const,
      entry: {
        id: 10,
        category: '境界体系' as const,
        title: '境界',
      },
    };

    expect(routeModalTargetPath(target)).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
    expect(routeModalTargetKey(target)).toBe('lore:v51:10');
    expect(routeModalTargetLabel(target)).toBe('正在打开设定词条');
    expect(resolveScopedModalTarget(target, {
      kind: 'gallery',
      backgroundVersion: 'v49',
      backgroundSearch: '?q=%E6%9E%97&share=x',
    })).toEqual({
      href: '/v49/modal/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C?q=%E6%9E%97',
      displayPath: '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
    });
  });

  it('resolves changelog lore paths through the changelog scoped modal route', () => {
    expect(resolveScopedModalRoute('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C?modalVersion=v49', 'changelog')).toEqual({
      href: '/changelog/(..)v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
      displayPath: '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
    });
  });

  it('leaves non-character modal paths canonical after cleaning query params', () => {
    expect(resolveScopedModalRoute('/v51?foo=bar#top', undefined)).toEqual({
      href: '/v51#top',
    });
    expect(cleanModalRoutePath('/v51/characters/%E6%9E%97?foo=bar#bio')).toBe('/v51/characters/%E6%9E%97#bio');
  });
});
