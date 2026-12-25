import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Device } from './device';
import { createPictures } from './pictures';

const size = { width: 1024, height: 1024, ratio: 1 };
const picture = (key: string) => ({ key, url: `https://map.test/${key}` });
const moment = (now: number) => ({ now, seconds: 0, clock: now / 1000, pan: [0, 0], pointed: null }) as const;

describe('createPictures', () => {
  const life = { current: createLifetime(liveRunner) };
  /** The textures on the graphics card. */
  const held = new Set<object>();
  const requests: string[] = [];
  let answers: (url: string, signal: AbortSignal) => Promise<unknown>;

  const pictures = () => createPictures({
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
    vi.stubGlobal('fetch', async (url: string, { signal }: { signal: AbortSignal }) => {
      requests.push(url.split('/').at(-1) ?? '');
      await answers(url, signal);
      return { blob: () => Promise.resolve({}) };
    });
    vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 8, height: 8, close() {} }));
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

  it('drops the pictures that were not shown for longest once there are too many', async () => {
    const all = Array.from({ length: 40 }, (_, index) => picture(String(index)));
    const shelf = pictures();
    await vi.waitFor(() => {
      shelf.want(all, 0);
      // A few are taken each frame.
      for (let frame = 0; frame < all.length; frame += 1) shelf.take(size, moment(0));
      expect(all.every((each) => shelf.answered(each))).toBe(true);
    });
    shelf.show(all[0], 5000);
    shelf.take(size, moment(5000));
    expect(shelf.show(all[0], 5000)).toBeDefined();
    expect(held.size).toBeLessThan(all.length);
  });
});
