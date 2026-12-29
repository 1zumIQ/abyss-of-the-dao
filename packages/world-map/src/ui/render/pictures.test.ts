import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Bitmap } from '../../../testing/map';
import type { Answer, Asked } from './bitmap';
import type { Device, Texture } from './device';
import { createPictures } from './pictures';

const size = { width: 1024, height: 1024 };
const picture = (key: string, width?: number) => ({ key, url: `https://map.test/${key}`, keeping: 'exact', width }) as const;
const moment = (now: number) => ({ now, clock: now / 1000 });

describe('createPictures', () => {
  const life = { current: createLifetime(liveRunner) };
  /** The textures on the graphics card. */
  const held = new Set<object>();
  const requests: string[] = [];
  /** The requests that the decoder has been told to end. */
  const ended: number[] = [];
  const decoders: Decoder[] = [];
  let answers: (url: string, signal: AbortSignal) => Promise<unknown>;
  /** Pixels along a side of every picture that comes, unless it is asked for smaller. */
  let side = 8;

  let ready = true;
  let [arrived, steps] = [0, 1];

  /** Decodes as the worker beside the map does, which the tests have no thread for. */
  class Decoder extends EventTarget {
    private readonly asked = new Map<number, AbortController>();
    constructor() {
      super();
      decoders.push(this);
    }
    postMessage({ id, url, width = side }: Asked) {
      if (url === undefined) {
        ended.push(id);
        this.asked.get(id)?.abort();
        return;
      }
      const request = new AbortController();
      this.asked.set(id, request);
      requests.push(url.split('/').at(-1) ?? '');
      const answer = (data: Answer) => { this.dispatchEvent(new MessageEvent('message', { data })); };
      answers(url, request.signal).then(
        () => { answer({ id, bitmap: new Bitmap(width) }); }, (error: unknown) => { answer({ id, failure: String(error) }); },
      );
    }
    terminate() {}
  }

  const pictures = () => createPictures({
    ready: () => ready,
    bytes: { exact: 4, packed: 1, apart: 1.5, grey: 0.5 },
    texture() {
      arrived++;
      return upload();
    },
  } as Partial<Device> as Device, life.current);

  function* upload() {
    const texture: Texture = { release: () => { held.delete(texture); } };
    held.add(texture);
    for (let step = 1; step < steps; step += 1) yield;
    return texture;
  }

  beforeEach(() => {
    life.current = createLifetime(liveRunner);
    held.clear();
    requests.length = 0;
    ended.length = 0;
    decoders.length = 0;
    answers = () => Promise.resolve();
    side = 8;
    ready = true;
    [arrived, steps] = [0, 1];
    vi.stubGlobal('ImageBitmap', Bitmap);
    vi.stubGlobal('Worker', Decoder);
  });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows a picture once it has arrived, and asks for it only once', async () => {
    const shelf = pictures();
    await vi.waitFor(() => {
      shelf.want([picture('a')], 0);
      shelf.take(size, moment(16), 10);
      expect(shelf.show(picture('a'), 16)).toMatchObject({ since: 16 });
    });
    expect(requests).toEqual(['a']);
  });

  it('keeps what a view asks for but does not show yet, even when the canvas runs out of room', async () => {
    const shelf = pictures();
    const all = ['coming', 'peaks', 'snow'].map((key) => picture(key, 2048));
    const [coming, ...shown] = all;
    side = 2048;
    await vi.waitFor(() => {
      shelf.want(all, 6800);
      shelf.take(size, moment(6800), 10);
      expect(all.every((each) => shelf.pace(each) === 'goes')).toBe(true);
    });
    for (const each of shown) shelf.show(each, 8000);
    shelf.want(all, 8000);
    shelf.take(size, moment(8000), 10);
    expect(shelf.show(coming, 9600)?.since).toBe(6800);
  });

  it('holds back pictures while the graphics card cannot take them, and asks for no more than a few', async () => {
    ready = false;
    const shelf = pictures();
    const all = Array.from({ length: 40 }, (_, index) => picture(String(index)));
    shelf.want(all, 0);
    await vi.waitFor(() => {
      expect(arrived).toBeGreaterThan(0);
      expect(arrived).toBe(requests.length);
    });
    shelf.take(size, moment(16), 10);
    shelf.want(all, 16);
    expect(held.size).toBe(0);
    expect(requests.length).toBeLessThan(all.length);
    ready = true;
    await vi.waitFor(() => {
      shelf.take(size, moment(32), 10);
      shelf.want(all, 32);
      expect(requests).toHaveLength(all.length);
    });
  });

  it('takes only one step in a frame that has no time for more', async () => {
    const shelf = pictures();
    shelf.want(['a', 'b', 'c', 'd'].map((key) => picture(key)), 0);
    await vi.waitFor(() => { expect(arrived).toBe(4); });
    expect(shelf.take(size, moment(16), 10, 0)).toBe(false);
    expect(held.size).toBe(1);
    expect(shelf.take(size, moment(32), 10)).toBe(true);
    expect(held.size).toBe(4);
  });

  it('keeps a scripted gesture waiting until the last upload step of a decoded picture', async () => {
    const shelf = pictures();
    steps = 2;
    shelf.want([picture('wedding')], 0);
    await vi.waitFor(() => { expect(arrived).toBe(1); });
    shelf.take(size, moment(16), 1);
    expect(shelf.pending).toBe(true);
    shelf.take(size, moment(32), 1);
    expect(shelf.pending).toBe(false);
  });

  it('gives a decoded picture back once all of it is on the graphics card, so that the decoder has room for others', async () => {
    const shelf = pictures();
    steps = 2;
    shelf.want([picture('large')], 0);
    await vi.waitFor(() => { expect(arrived).toBe(1); });
    shelf.take(size, moment(16), 1);
    expect(ended).toEqual([]);
    shelf.take(size, moment(32), 1);
    expect(ended).toEqual([1]);
  });

  it('keeps only what the last frame asked for while the page is out of sight', async () => {
    const shelf = pictures();
    const all = ['shown', 'passed'].map((key) => picture(key));
    await vi.waitFor(() => {
      shelf.want(all, 0);
      shelf.take(size, moment(0), 10);
      expect(all.every((each) => shelf.pace(each) === 'goes')).toBe(true);
    });
    shelf.want([all[0]], 16);
    shelf.keepShown();
    expect(all.map(shelf.pace)).toEqual(['goes', 'waits']);
    expect(held.size).toBe(1);
  });

  it('gives up on a picture that no view needs any more', async () => {
    let aborted = false;
    answers = (_, signal) => new Promise((_resolve, reject) => { signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); }); });
    const shelf = pictures();
    shelf.want([picture('a')], 0);
    await vi.waitFor(() => { expect(requests).toEqual(['a']); });
    shelf.want([], 16);
    await vi.waitFor(() => { expect(aborted).toBe(true); });
    expect(shelf.pace(picture('a'))).toBe('waits');
  });

  it('lets go of a picture that has come but that no view needs any more, unless a part of it is on the graphics card', async () => {
    const shelf = pictures();
    const closed = vi.spyOn(Bitmap.prototype, 'close');
    const all = ['begun', 'waits', 'needed'].map((key) => picture(key));
    shelf.want(all, 0);
    await vi.waitFor(() => { expect(arrived).toBe(3); });
    steps = 2;
    expect(shelf.take(size, moment(16), 1)).toBe(false);
    shelf.want([all[2]], 32);
    expect(closed).toHaveBeenCalledTimes(1);
    shelf.take(size, moment(32), 10);
    expect(all.map(shelf.pace)).toEqual(['goes', 'waits', 'goes']);
    expect(held.size).toBe(2);
    expect(closed).toHaveBeenCalledTimes(3);
  });

  it.each([0, 6000])('waits to retry from the time a picture fails after %i ms', async (failedAt) => {
    let fail = () => {};
    answers = () => new Promise((_, reject) => { fail = () => { reject(new Error('offline')); }; });
    const shelf = pictures();
    for (const now of [0, failedAt]) shelf.want([picture('a')], now);
    fail();
    await vi.waitFor(() => { expect(shelf.pace(picture('a'))).toBe('ends'); });
    shelf.want([picture('a')], failedAt + 16);
    expect(shelf.pace(picture('a'))).toBe('ends');
    answers = () => Promise.resolve();
    shelf.want([picture('a')], failedAt + 6000);
    expect(shelf.pace(picture('a'))).toBe('waits');
    await vi.waitFor(() => {
      shelf.take(size, moment(failedAt + 6016), 10);
      expect(shelf.pace(picture('a'))).toBe('goes');
    });
    expect(requests).toEqual(['a', 'a']);
  });

  it.each([
    ['crashes', new Event('error')],
    ['sends an invalid bitmap', new MessageEvent('message', { data: { id: 1, bitmap: {} } })],
  ] as const)('releases pending requests when a decoder %s and asks another later', async (_, failure) => {
    answers = () => new Promise(() => {});
    const shelf = pictures();
    shelf.want([picture('a')], 0);
    await vi.waitFor(() => { expect(requests).toEqual(['a']); });
    decoders[0].dispatchEvent(failure);
    await vi.waitFor(() => { expect(shelf.pace(picture('a'))).toBe('ends'); });
    answers = () => Promise.resolve();
    await vi.waitFor(() => {
      shelf.want([picture('a')], 6000);
      shelf.take(size, moment(6000), 10);
      expect(shelf.show(picture('a'), 6000)).toBeDefined();
    });
    expect(decoders).toHaveLength(2);
  });

  it('takes a larger one once it is needed, which comes in the place of the smaller', async () => {
    const shelf = pictures();
    const showing = async (width: number, now: number) => {
      await vi.waitFor(() => {
        shelf.want([picture('a', width)], now);
        shelf.take(size, moment(now), 10);
        expect(shelf.pace(picture('a', width))).toBe('goes');
      });
      return shelf.show(picture('a'), now);
    };
    const small = await showing(256, 16);
    expect([256, 1024].map((width) => shelf.pace(picture('a', width)))).toEqual(['goes', 'waits']);
    const large = await showing(1024, 5000);
    expect(large?.texture).not.toBe(small?.texture);
    expect(large).toMatchObject({ since: 16 });
    expect(held.size).toBe(1);
    await showing(256, 9000);
    expect(requests).toEqual(['a', 'a']);
  });

  describe('of forty pictures', () => {
    const all = Array.from({ length: 40 }, (_, index) => picture(String(index)));
    /** Loads all of them, and then shows only the first for a while. */
    async function settled() {
      const shelf = pictures();
      await vi.waitFor(() => {
        shelf.want(all, 0);
        // A few are taken each frame.
        for (let frame = 0; frame < all.length; frame += 1) shelf.take(size, moment(0), 10);
        expect(all.every((each) => shelf.pace(each) === 'goes')).toBe(true);
      });
      shelf.show(all[0], 5000);
      shelf.take(size, moment(5000), 10);
      return shelf;
    }

    it('drops those that were not shown for longest where they take too much memory', async () => {
      side = 1024;
      const shelf = await settled();
      expect(shelf.show(all[0], 5000)).toBeDefined();
      expect(held.size).toBeLessThan(all.length);
    });

    it('keeps those that are still asked for, however long they wait to be shown', async () => {
      side = 1024;
      const shelf = await settled();
      const kept = all.filter((each) => shelf.pace(each) === 'goes');
      const more = all.filter((each) => shelf.pace(each) === 'waits').slice(0, 4);
      await vi.waitFor(() => {
        shelf.want([...more, ...kept], 9000);
        shelf.take(size, moment(9000), 10);
        expect(more.every((each) => shelf.pace(each) === 'goes')).toBe(true);
      });
      expect(kept.every((each) => shelf.pace(each) === 'goes')).toBe(true);
    });

    it('keeps all where they are small', async () => {
      await settled();
      expect(held.size).toBe(all.length);
    });
  });
});
