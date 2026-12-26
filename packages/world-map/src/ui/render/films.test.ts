import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Device, Texture } from './device';
import { createFilms, type Wanted } from './films';
import type { Answer, Asked } from './projector';

const film = (key: string, frame: number): Wanted => ({ key, reels: [{ url: `https://map.test/${key}`, codec: 'av01' }], width: 64, frame });

describe('createFilms', () => {
  const life = { current: createLifetime(liveRunner) };
  /** The number of the frame that each texture on the graphics card shows. */
  const held = new Map<Texture, number>();
  const projectors: Projector[] = [];

  /** Hands over what the tests tell it to, as the worker does when it has decoded a frame. */
  class Projector extends EventTarget {
    readonly asked: Asked[] = [];
    ended = false;
    constructor() {
      super();
      projectors.push(this);
    }
    postMessage(asked: Asked) { this.asked.push(asked); }
    answer(data: Answer) { this.dispatchEvent(new MessageEvent('message', { data })); }
    hand(...frames: readonly number[]) { for (const frame of frames) this.answer({ picture: { timestamp: frame, close() {} } as VideoFrame }); }
    terminate() { this.ended = true; }
  }
  const films = () => createFilms({
    frame({ timestamp }) {
      const texture: Texture = { release: () => { held.delete(texture); } };
      held.set(texture, timestamp);
      return texture;
    },
  } as Partial<Device> as Device, life.current);
  const shown = (player: ReturnType<typeof films>, frame: number) => {
    const now = player.show({ key: 'a', frame });
    return now && [held.get(now.picture), held.get(now.next), now.share];
  };

  beforeEach(() => {
    life.current = createLifetime(liveRunner);
    held.clear();
    projectors.length = 0;
    vi.stubGlobal('Worker', Projector);
  });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
  });

  it('shows the two frames between which a film is, and lets go of those that have passed', () => {
    const player = films();
    player.play([film('a', -4)]);
    const [projector] = projectors;
    projector.answer({ drops: Float32Array.of(1, 2) });
    expect(player.plays('a')).toBe(true);
    expect(player.dropsOf('a')).toEqual(Float32Array.of(1, 2));
    expect(shown(player, 0)).toBeUndefined();
    projector.hand(0, 1, 2, 3);
    player.play([film('a', 2.25)]);
    expect(shown(player, 2.25)).toEqual([2, 3, 0.25]);
    expect([...held.values()]).toEqual([2, 3]);
  });

  it('keeps to the last frame that came where the next one is late', () => {
    const player = films();
    player.play([film('a', 0)]);
    projectors[0].hand(0, 1);
    player.play([film('a', 5.5)]);
    expect(shown(player, 5.5)).toEqual([1, 1, 0]);
    projectors[0].hand(5, 6);
    expect(shown(player, 5.5)).toEqual([5, 6, 0.5]);
  });

  it('loads one film after the other, plays them side by side and ends one that nobody wants any more', () => {
    const player = films();
    player.play([film('a', 8), film('b', -91)]);
    expect(projectors).toHaveLength(1);
    projectors[0].answer({ drops: Float32Array.of() });
    player.play([film('a', 9), film('b', -90)]);
    projectors[0].hand(9);
    player.play([film('b', -89)]);
    expect(projectors.map(({ ended }) => ended)).toEqual([true, false]);
    expect(held.size).toBe(0);
    expect(projectors[1].asked.at(-1)).toEqual({ frame: -89 });
  });

  it('tells when a film cannot be had', () => {
    const player = films();
    player.play([film('a', 0)]);
    expect(player.plays('a')).toBeUndefined();
    projectors[0].answer({ failure: 'offline' });
    expect(player.plays('a')).toBe(false);
    expect(shown(player, 3)).toBeUndefined();
  });
});
