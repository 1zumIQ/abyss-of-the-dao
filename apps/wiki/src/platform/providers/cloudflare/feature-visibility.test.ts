import { expect, it, vi } from 'vitest';
import { runPromise } from '@daoyuan/effect-kit/run';
import { WORKSHOP_SHARES_VISIBILITY_PATH } from '@daoyuan/sharing/domain';
import { WORLD_MAP_VISIBILITY_PATH } from '@/features/gallery/world-map-visibility-path';
import { serveFeatureVisibility } from './feature-visibility';

const request = (path: string, method = 'HEAD') => new Request(new URL(path, 'https://wiki.example'), { method });

it.each([
  [WORLD_MAP_VISIBILITY_PATH, 'world-map'],
  [WORKSHOP_SHARES_VISIBILITY_PATH, 'workshop-personalized-shares'],
])('answers %s from its own switch without caching the decision', async (path, key) => {
  let enabled = true;
  const flags = { getBooleanValue: async (name: string, fallback: boolean) => name === key ? enabled : fallback };
  const read = () => runPromise(serveFeatureVisibility(request(path), flags));
  const shown = await read();
  expect(shown?.status).toBe(204);
  expect(shown?.headers.get('cache-control')).toBe('no-store');
  enabled = false;
  expect((await read())?.status).toBe(200);
});

it.each([
  ['missing', undefined],
  ['throwing', { getBooleanValue: async () => { throw new Error('unavailable'); } }],
] as const)('keeps the feature off with a %s binding', async (_case, binding) => {
  const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const response = await runPromise(serveFeatureVisibility(request(WORLD_MAP_VISIBILITY_PATH), binding));
  expect(response?.status).toBe(200);
  expect(warnings).toHaveBeenCalledOnce();
});

it('leaves every other request to the Wiki', async () => {
  const getBooleanValue = vi.fn(async () => true);
  expect(await runPromise(serveFeatureVisibility(request('/v57', 'GET'), { getBooleanValue }))).toBeUndefined();
  expect(getBooleanValue).not.toHaveBeenCalled();
});
