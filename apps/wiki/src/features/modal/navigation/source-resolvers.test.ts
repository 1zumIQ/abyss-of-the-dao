import { describe, expect, it } from 'vitest';
import { isRootModalSlotPath } from './canonical-modal-route';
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

  it('maps Workshop detail routes into the shared modal slot without query state', () => {
    const uuid = '0198c0de-0000-7000-8000-000000000001';
    expect(resolveRootSlotModalRoute(`/vws/characters/${uuid}?portrait=female#top`)).toEqual({
      href: `/modal/vws/characters/${uuid}`,
      displayPath: `/vws/characters/${uuid}#top`,
    });
    expect(resolveRootSlotModalRoute(`/vws/lore/${uuid}`)).toEqual({
      href: `/modal/vws/lore/${uuid}`,
      displayPath: `/vws/lore/${uuid}`,
    });
    expect(isRootModalSlotPath(`/modal/vws/lore/${uuid}`)).toBe(true);
    expect(isRootModalSlotPath(`/vws/lore/${uuid}`)).toBe(false);
    expect(resolveRootSlotModalRoute('/vws/lore/not-an-entry')).toEqual({ href: '/vws/lore/not-an-entry' });
  });

  it('falls back to a clean canonical route for unsupported paths', () => {
    expect(resolveRootSlotModalRoute('/v51?modalVersion=v49#section')).toEqual({
      href: '/v51#section',
    });
  });
});
