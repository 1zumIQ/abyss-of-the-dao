import { describe, expect, it } from 'vitest';
import {
  resolveRootSlotModalRoute,
} from "./source-resolvers";

describe('resolveRootSlotModalRoute', () => {
  it('maps canonical character routes into the shared modal slot', () => {
    expect(resolveRootSlotModalRoute(
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?portrait=female&modalVersion=v49#portrait',
    )).toEqual({
      href: '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?portrait=female#portrait',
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
