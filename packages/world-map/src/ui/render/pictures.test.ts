import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Answer, Asked } from './decoder';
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
  const decoders: Decoder[] = [];
  let answers: (url: string, signal: AbortSignal) => Promise<unknown>;
  /** Pixels along a side of every picture that comes, unless it is asked for smaller. */
  let side = 8;

  let ready = true;
  /** Steps in which a picture goes to the graphics card, and the pictures whose memory was given back. */
  let [steps, closed] = [1, 0];

  /** Decodes as the worker beside the map does, which the tests have no thread for. */
  class Decoder extends EventTarget {
    private readonly asked = new Map<number, AbortController>();
    constructor() {
      super();
      decoders.push(this);
    }
    postMessage({ id, url, width = side }: Asked & { width?: number }) {
      if (url === undefined) {
        this.asked.get(id)?.abort();
        return;
      }
      const request = new AbortController();
      this.asked.set(id, request);
      requests.push(url.split('/').at(-1) ?? '');
      const answer = (data: Answer) => { this.dispatchEvent(new MessageEvent('message', { data })); };
      answers(url, request.signal).then(
        () => { answer({ id, bitmap: { width, height: width, close() { closed += 1; } } }); }, (error: unknown) => { answer({ id, failure: String(error) }); },
      );
    }
    terminate() {}
  }

  const pictures = () => createPictures({
    ready: () => ready,
    bytes: { exact: 4, packed: 1, apart: 1.5, grey: 0.5 },
    * texture() {
      const texture: Texture = { release: () => { held.delete(texture); } };
      held.add(texture);
      for (let step = 1; step < steps; step += 1) yield;
      return texture;
    },
  } as Partial<Device> as Device, life.current);

  beforeEach(() => {
    life.current = createLifetime(liveRunner);
    held.clear();
    requests.length = 0;
    decoders.length = 0;
    answers = () => Promise.resolve();
    side = 8;
    ready = true;
    [steps, closed] = [1, 0];
    vi.stubGlobal('Worker', Decoder);
  });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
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
      expect(all.every(shelf.answered)).toBe(true);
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
    const turns = async () => { for (let turn = 0; turn < 20; turn += 1) { shelf.want(all, 0); shelf.take(size, moment(turn), 10); await new Promise((done) => { setTimeout(done); }); } };
    await turns();
    expect(held.size).toBe(0);
    expect(requests.length).toBeLessThan(all.length);
    ready = true;
    await turns();
    expect(requests).toHaveLength(all.length);
  });

  it('takes only one step in a frame that has no time for more', async () => {
    const shelf = pictures();
    shelf.want(['a', 'b', 'c', 'd'].map((key) => picture(key)), 0);
    await vi.waitFor(() => { expect(requests).toHaveLength(4); });
    await new Promise((done) => { setTimeout(done); });
    expect(shelf.take(size, moment(16), 10, 0)).toBe(false);
    expect(held.size).toBe(1);
    expect(shelf.take(size, moment(32), 10)).toBe(true);
    expect(held.size).toBe(4);
  });

  it('gives up on a picture that no view needs any more', async () => {
    let aborted = false;
    answers = (_, signal) => new Promise((_resolve, reject) => { signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); }); });
    const shelf = pictures();
    shelf.want([picture('a')], 0);
    await vi.waitFor(() => { expect(requests).toEqual(['a']); });
    shelf.want([], 16);
    await vi.waitFor(() => { expect(aborted).toBe(true); });
    expect(shelf.answered(picture('a'))).toBe(false);
  });

  it('lets go of a picture that has come but that no view needs any more, unless a part of it is on the graphics card', async () => {
    const shelf = pictures();
    const all = ['begun', 'waits', 'needed'].map((key) => picture(key));
    shelf.want(all, 0);
    await vi.waitFor(() => { expect(requests).toHaveLength(3); });
    await new Promise((done) => { setTimeout(done); });
    steps = 2;
    expect(shelf.take(size, moment(16), 1)).toBe(false);
    shelf.want([all[2]], 32);
    expect(closed).toBe(1);
    shelf.take(size, moment(32), 10);
    expect(all.map(shelf.holds)).toEqual([true, false, true]);
    expect(held.size).toBe(2);
    expect(closed).toBe(3);
  });

  it('asks again for a picture that failed, but not at once', async () => {
    answers = () => Promise.reject(new Error('offline'));
    const shelf = pictures();
    shelf.want([picture('a')], 0);
    await vi.waitFor(() => { expect(shelf.answered(picture('a'))).toBe(true); });
    expect(shelf.holds(picture('a'))).toBe(false);
    shelf.want([picture('a')], 1000);
    expect(shelf.answered(picture('a'))).toBe(true);
    answers = () => new Promise(() => {});
    shelf.want([picture('a')], 6000);
    // Now it may come after all.
    expect(shelf.answered(picture('a'))).toBe(false);
    await vi.waitFor(() => { expect(requests).toEqual(['a', 'a']); });
  });

  it('does without the pictures of a decoder that breaks, and asks another for them later', async () => {
    answers = () => new Promise(() => {});
    const shelf = pictures();
    shelf.want([picture('a')], 0);
    await vi.waitFor(() => { expect(requests).toEqual(['a']); });
    decoders[0].dispatchEvent(new Event('error'));
    await vi.waitFor(() => { expect(shelf.answered(picture('a'))).toBe(true); });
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
        expect(shelf.answered(picture('a', width))).toBe(true);
      });
      return shelf.show(picture('a'), now);
    };
    const small = await showing(256, 16);
    expect([256, 1024].map((width) => shelf.holds(picture('a', width)))).toEqual([true, false]);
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
        expect(all.every((each) => shelf.answered(each))).toBe(true);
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
      const kept = all.filter((each) => shelf.holds(each));
      const more = all.filter((each) => !shelf.holds(each)).slice(0, 4);
      await vi.waitFor(() => {
        shelf.want([...more, ...kept], 9000);
        shelf.take(size, moment(9000), 10);
        expect(more.every((each) => shelf.holds(each))).toBe(true);
      });
      expect(kept.every((each) => shelf.holds(each))).toBe(true);
    });

    it('keeps all where they are small', async () => {
      await settled();
      expect(held.size).toBe(all.length);
    });
  });
});
