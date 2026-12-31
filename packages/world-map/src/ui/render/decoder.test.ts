import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Bitmap } from '../../../testing/map';
import type { Answer, Asked } from './bitmap';

/** The thread as the map sees it: what it is asked, what it decodes and what it answers. */
let thread: EventTarget;
const [decoded, answered]: [string[], number[]] = [[], []];
const ask = (asked: Asked) => { thread.dispatchEvent(new MessageEvent('message', { data: asked })); };

beforeEach(async () => {
  thread = new EventTarget();
  [decoded.length, answered.length] = [0, 0];
  vi.stubGlobal('addEventListener', thread.addEventListener.bind(thread));
  vi.stubGlobal('removeEventListener', thread.removeEventListener.bind(thread));
  vi.stubGlobal('postMessage', ({ id }: Answer) => { answered.push(id); });
  vi.stubGlobal('fetch', (url: string) => Promise.resolve({ blob: () => Promise.resolve(url) }));
  vi.stubGlobal('createImageBitmap', (url: string) => {
    decoded.push(url);
    return Promise.resolve(new Bitmap(8));
  });
  vi.resetModules();
  await import('./decoder');
});
afterEach(() => { vi.unstubAllGlobals(); });

it('decodes ten tiles beside each other', async () => {
  for (let id = 1; id <= 10; id += 1) ask({ id, url: `tile ${id}` });
  await vi.waitFor(() => { expect(answered).toHaveLength(10); });
});

it('holds a large picture back until the map has taken the one before, or no longer wants it', async () => {
  for (const [index, url] of ['first', 'second', 'third', 'fourth'].entries()) ask({ id: index + 1, url, width: 3000 });
  await vi.waitFor(() => { expect(answered).toEqual([1]); });
  expect(decoded).toEqual(['first']);
  // The third is given up while it waits, so it never takes the room of another.
  ask({ id: 3 });
  ask({ id: 1 });
  await vi.waitFor(() => { expect(answered).toEqual([1, 2]); });
  ask({ id: 2 });
  await vi.waitFor(() => { expect(answered).toEqual([1, 2, 4]); });
  expect(decoded).toEqual(['first', 'second', 'fourth']);
});

it('takes a picture whose maps lie under each other for as large as all of them are', async () => {
  for (const id of [1, 2]) ask({ id, url: `maps ${id}`, width: 2048, tall: 3 });
  await vi.waitFor(() => { expect(answered).toEqual([1]); });
  ask({ id: 3, url: 'tile', width: 1024 });
  await vi.waitFor(() => { expect(decoded).toEqual(['maps 1']); });
  ask({ id: 1 });
  await vi.waitFor(() => { expect(answered).toEqual([1, 2, 3]); });
});

it('gives room back for a picture that cannot be decoded', async () => {
  vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('broken')));
  for (const id of [1, 2]) ask({ id, url: `broken ${id}`, width: 9000 });
  await vi.waitFor(() => { expect(answered).toEqual([1, 2]); });
});
