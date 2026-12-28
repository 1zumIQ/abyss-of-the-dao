import { expect, it, vi } from 'vitest';
import { WORLD_MAP_VISIBILITY_PATH } from '@/features/gallery/world-map-visibility-path';
import { serveWorldMapVisibility } from './world-map-visibility';

const request = (path: string, method = 'HEAD') => new Request(new URL(path, 'https://wiki.example'), { method });
const flags = (value: boolean) => ({ getBooleanValue: vi.fn(async (_key: string) => value) });

it.each([[true, 204], [false, 200]])('answers the world map switch at %s with %s, uncached', async (value, status) => {
  const binding = flags(value);
  const response = await serveWorldMapVisibility(request(WORLD_MAP_VISIBILITY_PATH), binding);
  expect(response?.status).toBe(status);
  expect(response?.headers.get('cache-control')).toBe('no-store');
  expect(binding.getBooleanValue).toHaveBeenCalledExactlyOnceWith('world-map', false);
});

it.each([
  ['missing', undefined],
  ['throwing', { getBooleanValue: async () => { throw new Error('unavailable'); } }],
] as const)('keeps the world map off with a %s binding', async (_case, binding) => {
  const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const response = await serveWorldMapVisibility(request(WORLD_MAP_VISIBILITY_PATH), binding);
  expect(response?.status).toBe(200);
  expect(warnings).toHaveBeenCalledOnce();
});

it('leaves every other request to the Wiki', async () => {
  const binding = flags(true);
  expect(await serveWorldMapVisibility(request('/v57', 'GET'), binding)).toBeUndefined();
  expect(binding.getBooleanValue).not.toHaveBeenCalled();
});
