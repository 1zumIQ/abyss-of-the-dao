import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createOnDemand } from './on-demand';
import { RETRY_MS } from './pictures';

const clock = { current: makeTestRunner() };
beforeEach(() => { clock.current = makeTestRunner(); });
afterEach(() => clock.current.dispose());

/** Asks for shaders that come, fail or are not heard of, one answer for each time that they are loaded. */
function begin(...answers: readonly (() => Promise<string>)[]) {
  const left = [...answers];
  const load = vi.fn(() => left.shift()?.() ?? Promise.reject(new Error('asked too often')));
  const taken: string[] = [];
  const shaders = createOnDemand(createLifetime(clock.current.runner), load, (come) => { taken.push(come); });
  return { shaders, load, taken };
}
const comes = () => Promise.resolve('shaders');
const fails = () => Promise.reject(new Error('offline'));
const stalls = () => new Promise<string>(() => {});

it('loads nothing before it is asked, and everything once', async () => {
  const { shaders, load, taken } = begin(comes);
  expect(load).not.toHaveBeenCalled();
  for (let frame = 0; frame < 3; frame += 1) shaders.ask();
  await vi.waitFor(() => { expect(taken).toEqual(['shaders']); });
  shaders.ask();
  expect(load).toHaveBeenCalledTimes(1);
  expect(shaders.missing).toBe(false);
});

it('says when they cannot be had, and asks for them anew a while later', async () => {
  const { shaders, load, taken } = begin(fails, comes);
  shaders.ask();
  await vi.waitFor(() => { expect(shaders.missing).toBe(true); });
  shaders.ask();
  expect(load).toHaveBeenCalledTimes(1);
  await clock.current.advance(RETRY_MS);
  expect(shaders.missing).toBe(false);
  shaders.ask();
  await vi.waitFor(() => { expect(taken).toEqual(['shaders']); });
});

it('does not wait for ever for an answer', async () => {
  const { shaders } = begin(stalls);
  shaders.ask();
  await clock.current.advance('19 seconds');
  expect(shaders.missing).toBe(false);
  await clock.current.advance('1 second');
  expect(shaders.missing).toBe(true);
});
