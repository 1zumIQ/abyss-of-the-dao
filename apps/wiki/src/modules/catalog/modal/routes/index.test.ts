import {
  cleanModalRoutePath,
  resolveModalRoute,
  resolveModalTarget,
  routeModalTargetKey,
  routeModalTargetLabel,
  routeModalTargetPath,
} from './index';

describe('modal route contracts', () => {
  it('builds typed character targets without changing route shapes', () => {
    const target = { kind: 'character' as const, version: 'v51' as const, name: '林若悠' };

    expect(routeModalTargetPath(target)).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(routeModalTargetKey(target)).toBe('character:v51:%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(routeModalTargetLabel(target)).toBe('正在打开人物详情');
    expect(resolveModalTarget(target)).toEqual({
      href: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
  });

  it('builds typed lore targets without changing route shapes', () => {
    const target = {
      kind: 'lore' as const,
      version: 'v51' as const,
      entry: { id: 10, category: '境界体系' as const, title: '境界' },
    };

    expect(routeModalTargetPath(target)).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
    expect(routeModalTargetKey(target)).toBe('lore:v51:10');
    expect(routeModalTargetLabel(target)).toBe('正在打开设定词条');
  });

  it('removes display query state while retaining hashes', () => {
    expect(resolveModalRoute('/v51?foo=bar#top')).toEqual({ href: '/v51#top' });
    expect(cleanModalRoutePath('/v51/characters/%E6%9E%97?foo=bar#bio')).toBe('/v51/characters/%E6%9E%97#bio');
  });
});
