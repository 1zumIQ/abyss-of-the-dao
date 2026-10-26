import { describe, expect, it, vi } from 'vitest';
import { wikiGalleryData } from './gallery-data';

describe('Wiki gallery data', () => {
  it('renders an unavailable featured Top N instead of failing when the applause runtime is unavailable', async () => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', undefined);
    vi.stubEnv('KV_REST_API_URL', undefined);
    vi.stubEnv('KV_REST_API_TOKEN', undefined);
    vi.stubEnv('APPLAUSE_IP_HMAC_SECRET', undefined);
    const data = await wikiGalleryData.loadVersionGalleryData('v51');

    expect(data.sourceVersion).toBe('v51');
    expect(data.characters.length).toBeGreaterThan(0);
    expect(data.featuredTop).toEqual({ state: 'unavailable' });
  });
});
