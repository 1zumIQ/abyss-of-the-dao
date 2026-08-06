import { describe, expect, it } from 'vitest';
import {
  buildGalleryModalBackgroundSearch,
  resolveGalleryModalRoute,
} from './gallery-modal-routes';

describe('Gallery modal routes', () => {
  it('maps character routes to their canonical intercepted path', () => {
    expect(resolveGalleryModalRoute(
      '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?share=x#frag',
    )).toEqual({
      href: '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0#frag',
      displayPath: '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0#frag',
    });
  });

  it('keeps Gallery filters in background state instead of the modal route', () => {
    expect(buildGalleryModalBackgroundSearch(
      '?q=%E6%9E%97&gender=%E5%A5%B3&sort=ranked&share=x&fragment=y',
    )).toBe('?q=%E6%9E%97&gender=%E5%A5%B3&sort=ranked');
    expect(buildGalleryModalBackgroundSearch(
      '?sort=legacy&share=x',
    )).toBe('?sort=legacy');

    expect(resolveGalleryModalRoute(
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    )).toEqual({
      href: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
  });

  it('keeps the portrait variant on the visible character path', () => {
    expect(resolveGalleryModalRoute(
      '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female&share=x#portrait',
    )).toEqual({
      href: '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female#portrait',
      displayPath: '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female#portrait',
    });
  });

  it('scopes lore routes without leaking display query state', () => {
    expect(resolveGalleryModalRoute(
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C?share=x',
    )).toEqual({
      href: '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
      displayPath: '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
    });
  });
});
