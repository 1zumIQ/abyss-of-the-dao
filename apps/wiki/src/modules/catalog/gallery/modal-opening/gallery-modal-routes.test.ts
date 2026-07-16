import {
  buildGalleryModalBackgroundSearch,
  resolveGalleryModalRoute,
} from './gallery-modal-routes';

describe('Gallery modal routes', () => {
  it('scopes character routes to the background Gallery version', () => {
    expect(resolveGalleryModalRoute(
      '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?share=x#frag',
      { backgroundVersion: 'v51' },
    )).toEqual({
      href: '/v51/modal/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0#frag',
      displayPath: '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0#frag',
    });
  });

  it('keeps Gallery filters on the hidden modal href only', () => {
    expect(buildGalleryModalBackgroundSearch(
      '?q=%E6%9E%97&gender=%E5%A5%B3&sort=ranked&share=x&fragment=y',
    )).toBe('?q=%E6%9E%97&gender=%E5%A5%B3&sort=ranked');

    expect(resolveGalleryModalRoute(
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      {
        backgroundVersion: 'v51',
        backgroundSearch: '?q=%E6%9E%97&gender=%E5%A5%B3&share=x&fragment=y',
      },
    )).toEqual({
      href: '/v51/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=%E6%9E%97&gender=%E5%A5%B3',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
  });

  it('keeps the portrait variant on the visible character path', () => {
    expect(resolveGalleryModalRoute(
      '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female&share=x#portrait',
      { backgroundVersion: 'v52', backgroundSearch: '?q=%E9%9F%A9&portrait=female' },
    )).toEqual({
      href: '/v52/modal/v52/characters/%E9%9F%A9%E7%AB%8B?q=%E9%9F%A9#portrait',
      displayPath: '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female#portrait',
    });
  });

  it('scopes lore routes without leaking display query state', () => {
    expect(resolveGalleryModalRoute(
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C?share=x',
      { backgroundVersion: 'v49', backgroundSearch: '?q=%E6%9E%97&share=x' },
    )).toEqual({
      href: '/v49/modal/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C?q=%E6%9E%97',
      displayPath: '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
    });
  });
});
