import { expect, it, vi } from 'vitest';

import { forwardFeedResult } from './feed-result';

it.each([
  ['success', { items: [{ id: 'notice' }] }],
  ['domain rejection', { code: 'NOT_FOUND' }],
] as const)('forwards detached %s data and releases the Feed result', async (_kind, data) => {
  const dispose = vi.fn();
  const raw = { schemaVersion: 1, data, [Symbol.dispose]: dispose };
  const result = await forwardFeedResult(Promise.resolve(raw));

  expect(result).toEqual({ schemaVersion: 1, data });
  expect(Reflect.get(result, 'data')).not.toBe(data);
  expect(Symbol.dispose in result).toBe(false);
  expect(dispose).toHaveBeenCalledOnce();
});

it('releases the Feed result when its data cannot be cloned', async () => {
  const dispose = vi.fn();
  const raw = { data: () => {}, [Symbol.dispose]: dispose };
  await expect(forwardFeedResult(Promise.resolve(raw))).rejects.toMatchObject({ name: 'DataCloneError' });
  expect(dispose).toHaveBeenCalledOnce();
});
