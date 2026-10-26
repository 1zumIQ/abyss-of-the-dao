import { describe, expect, it } from 'vitest';
import {
  resolveInterceptedModalRoute,
  resolveRootSlotModalRoute,
} from './source-resolvers';

describe('resolveInterceptedModalRoute', () => {
  it('maps character routes to their canonical intercepted path', () => {
    expect(resolveInterceptedModalRoute(
      '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?share=x#frag',
    )).toEqual({
      href: '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0#frag',
      displayPath: '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0#frag',
    });
    expect(resolveInterceptedModalRoute(
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    )).toEqual({
      href: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
  });

  it('keeps the portrait variant on the visible character path', () => {
    expect(resolveInterceptedModalRoute(
      '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female&share=x#portrait',
    )).toEqual({
      href: '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female#portrait',
      displayPath: '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female#portrait',
    });
  });

  it('scopes lore routes without leaking display query state', () => {
    expect(resolveInterceptedModalRoute(
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C?share=x',
    )).toEqual({
      href: '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
      displayPath: '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
    });
  });
});

describe('resolveRootSlotModalRoute', () => {
  it('maps canonical character routes into the shared modal slot', () => {
    expect(resolveRootSlotModalRoute(
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?portrait=female&modalVersion=v49#portrait',
    )).toEqual({
      href: '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0#portrait',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?portrait=female#portrait',
    });
  });

  it('drops invalid or modal-only character query state', () => {
    expect(resolveRootSlotModalRoute(
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?portrait=invalid&modalSequenceVersion=v50',
    )).toEqual({
      href: '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
  });

  it('maps canonical lore routes into the shared modal slot', () => {
    expect(resolveRootSlotModalRoute('/v51/lore/%E5%8A%BF%E5%8A%9B/%E9%9D%92%E4%BA%91%E9%97%A8?ignored=1')).toEqual({
      href: '/modal/v51/lore/%E5%8A%BF%E5%8A%9B/%E9%9D%92%E4%BA%91%E9%97%A8',
      displayPath: '/v51/lore/%E5%8A%BF%E5%8A%9B/%E9%9D%92%E4%BA%91%E9%97%A8',
    });
  });

  it('falls back to a clean canonical route for unsupported paths', () => {
    expect(resolveRootSlotModalRoute('/v51?modalVersion=v49#section')).toEqual({
      href: '/v51#section',
    });
  });
});
