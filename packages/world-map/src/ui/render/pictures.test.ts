import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Device } from './device';
import { createPictures } from './pictures';

const size = { width: 1024, height: 1024, ratio: 1 };
const picture = (key: string, width?: number) => ({ key, url: `https://map.test/${key}`, keeping: 'exact', width }) as const;
const moment = (now: number) => ({ now, seconds: 0, clock: now / 1000, pan: [0, 0], pointed: null, chosen: new Set<string>(), passing: false }) as const;

describe('createPictures', () => {
  const life = { current: createLifetime(liveRunner) };
  /** The textures on the graphics card. */
  const held = new Set<object>();
  const requests: string[] = [];
  let answers: (url: string, signal: AbortSignal) => Promise<unknown>;
  /** Pixels along a side of every picture that comes, unless it is asked for smaller. */
  let side = 8;

  let ready = true;

  const pictures = () => createPictures({
    ready: () => ready,
    bytes: { exact: 4, packed: 1, apart: 1.5, grey: 0.5 },
    texture() {
      const texture = { release: () => { held.delete(texture); } };
      held.add(texture);
      return texture;
    },
  } as Partial<Device> as Device, life.current);

  beforeEach(() => {
    life.current = createLifetime(liveRunner);
    held.clear();
    requests.length = 0;
    answers = () => Promise.resolve();
    side = 8;
    ready = true;
    vi.stubGlobal('fetch', async (url: string, { signal }: { signal: AbortSignal }) => {
      requests.push(url.split('/').at(-1) ?? '');
      await answers(url, signal);
      return { blob: () => Promise.resolve({}) };
    });
    vi.stubGlobal('createImageBitmap', (_: unknown, { resizeWidth = side }: ImageBitmapOptions) => Promise.resolve({ width: resizeWidth, height: resizeWidth, close() {} }));
  });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
  });

  it('shows a picture once it has arrived, and asks for it only once', async () => {
    const shelf = pictures();
    await vi.waitFor(() => {
      shelf.want([picture('a')], 0);
      shelf.take(size, moment(16));
      expect(shelf.show(picture('a'), 16)).toMatchObject({ since: 16 });
    });
    expect(requests).toEqual(['a']);
  });

  it('holds back pictures while the graphics card cannot take them, and asks for no more than a few', async () => {
    ready = false;
    const shelf = pictures();
    const all = Array.from({ length: 40 }, (_, index) => picture(String(index)));
    const turns = async () => { for (let turn = 0; turn < 20; turn += 1) { shelf.want(all, 0); shelf.take(size, moment(turn)); await new Promise((done) => { setTimeout(done); }); } };
    await turns();
    expect(held.size).toBe(0);
    expect(requests.length).toBeLessThan(all.length);
    ready = true;
    await turns();
    expect(requests).toHaveLength(all.length);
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

  it('asks again for a picture that failed, but not at once', async () => {
    answers = () => Promise.reject(new Error('offline'));
    const shelf = pictures();
    shelf.want([picture('a')], 0);
    await vi.waitFor(() => { expect(shelf.answered(picture('a'))).toBe(true); });
    shelf.want([picture('a')], 1000);
    shelf.want([picture('a')], 6000);
    await vi.waitFor(() => { expect(requests).toEqual(['a', 'a']); });
  });

  it('takes a larger one once it is needed, which comes in the place of the smaller', async () => {
    const shelf = pictures();
    const showing = async (width: number, now: number) => {
      await vi.waitFor(() => {
        shelf.want([picture('a', width)], now);
        shelf.take(size, moment(now));
        expect(shelf.answered(picture('a', width))).toBe(true);
      });
      return shelf.show(picture('a'), now);
    };
    const small = await showing(256, 16);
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
        for (let frame = 0; frame < all.length; frame += 1) shelf.take(size, moment(0));
        expect(all.every((each) => shelf.answered(each))).toBe(true);
      });
      shelf.show(all[0], 5000);
      shelf.take(size, moment(5000));
      return shelf;
    }

    it('drops those that were not shown for longest where they take too much memory', async () => {
      side = 1024;
      const shelf = await settled();
      expect(shelf.show(all[0], 5000)).toBeDefined();
      expect(held.size).toBeLessThan(all.length);
    });

    it('keeps all where they are small', async () => {
      await settled();
      expect(held.size).toBe(all.length);
    });
  });
});
