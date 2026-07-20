import { describe, expect, it } from 'vitest';
import {
  cleanModalRoutePath,
  isRootModalSlotPath,
  parseCanonicalModalRoute,
  resolveModalRoute,
  resolveModalTarget,
  rootModalSlotPath,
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

  it('parses canonical character routes and keeps only valid display state', () => {
    const route = parseCanonicalModalRoute(
      '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female&share=x#portrait',
    );

    expect(route).toEqual({
      kind: 'character',
      version: 'v52',
      name: '%E9%9F%A9%E7%AB%8B',
      hash: '#portrait',
      displayPath: '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female#portrait',
    });
    expect(route && rootModalSlotPath(route, '?q=%E9%9F%A9')).toBe(
      '/modal/v52/characters/%E9%9F%A9%E7%AB%8B?q=%E9%9F%A9#portrait',
    );
  });

  it('parses canonical lore routes without leaking display query state', () => {
    const route = parseCanonicalModalRoute(
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C?ignored=1#entry',
    );

    expect(route).toEqual({
      kind: 'lore',
      version: 'v51',
      category: '%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB',
      entry: '10-%E5%A2%83%E7%95%8C',
      hash: '#entry',
      displayPath: '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C#entry',
    });
    expect(route && rootModalSlotPath(route)).toBe(
      '/modal/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C#entry',
    );
  });

  it('recognizes only the new root modal slot path shape', () => {
    expect(isRootModalSlotPath('/modal/v51/characters/%E6%9E%97')).toBe(true);
    expect(isRootModalSlotPath('/modal/v51/lore/%E5%A2%83%E7%95%8C/10-%E5%A2%83%E7%95%8C')).toBe(true);
    expect(isRootModalSlotPath('/v49/modal/v51/characters/%E6%9E%97')).toBe(false);
    expect(isRootModalSlotPath('/modal/v51/characters')).toBe(false);
    expect(isRootModalSlotPath('/modal/v51/characters/%E6%9E%97/extra')).toBe(false);
    expect(isRootModalSlotPath('/modal/v51/lore/%E5%A2%83%E7%95%8C/10-%E5%A2%83%E7%95%8C/extra')).toBe(false);
    expect(parseCanonicalModalRoute('/v51')).toBeUndefined();
  });
});
