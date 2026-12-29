import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMaking } from './when-made';

const reported = vi.hoisted(() => vi.fn());
vi.mock('@daoyuan/effect-kit/defect', async (original) => ({ ...await original<object>(), reportDefect: reported }));

const life = { current: createLifetime(liveRunner) };
beforeEach(() => { life.current = createLifetime(liveRunner); });
afterEach(() => { life.current.close(); });

it('raises a pipeline that the driver refuses, and tells it from one that is still being made', async () => {
  const { whenMade, refused } = createMaking(life.current);
  const [error, take] = [new Error('too long'), vi.fn()];
  whenMade('woven', new Promise(() => {}), take);
  whenMade('tile', Promise.resolve('made'), take);
  whenMade('passage', Promise.reject(error), take);
  await vi.waitFor(() => { expect(refused('passage')).toBe(true); });
  expect([refused('woven'), refused('tile')]).toEqual([false, false]);
  expect(take.mock.calls).toEqual([['made']]);
  expect(reported).toHaveBeenCalledWith(error);
});
