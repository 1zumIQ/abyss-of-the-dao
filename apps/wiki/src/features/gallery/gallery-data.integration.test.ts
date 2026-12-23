import { describe, expect, it, vi } from 'vitest';
import { loadVersionGalleryData } from './gallery-data';

vi.mock('next/cache', () => import('vinext/shims/cache'));

describe('Wiki gallery data', () => {
  it('renders an unavailable featured Top N instead of failing when the applause runtime is unavailable', async () => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', undefined);
    vi.stubEnv('KV_REST_API_URL', undefined);
    vi.stubEnv('KV_REST_API_TOKEN', undefined);
    vi.stubEnv('CONSUMER_SUBJECT_HMAC_SECRET', undefined);
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const data = await loadVersionGalleryData('v51');

    expect(data.source).toEqual({ kind: 'builtin', version: 'v51' });
    expect(data.characters.length).toBeGreaterThan(0);
    expect(data.featuredTop).toEqual({ state: 'unavailable' });
    expect(warnings).toHaveBeenCalledOnce();
  });
});
