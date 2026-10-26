import { expect, it } from 'vitest';

import { GET } from './route';

it('serves the observed exit IP badge from the root route', async () => {
  const response = GET(new Request('https://check-ip.mayuworld.com/', {
    headers: { 'cf-ray': '0123456789abcdef-NRT', 'cf-connecting-ip': '203.0.113.7', 'cf-ipcountry': 'SG' },
  }));

  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('x-robots-tag')).toContain('noindex');
  expect(await response.text()).toContain('203.0.113.7');
});
