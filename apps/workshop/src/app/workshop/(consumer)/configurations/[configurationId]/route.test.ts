import { describe, expect, it } from 'vitest';

import { GET } from './route';

describe('legacy Workshop configuration route', () => {
  it('returns a temporary HTTP redirect with an exact Location', async () => {
    const response = GET();

    expect(response.status).toBe(307);
    expect(response.headers.get('location'))
      .toBe('/workshop/configurations');
    await expect(response.text()).resolves.toBe('');
  });
});
