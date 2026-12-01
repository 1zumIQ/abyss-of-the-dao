// @vitest-environment jsdom
import { runInNewContext } from 'node:vm';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { checkWorkshopRegionalIngress } from './regional-ingress';

function request(path: string, country?: string, method = 'GET') {
  return Object.assign(new Request('https://preview.daoyuan.mayuworld.com' + path, { method }), { cf: { country } });
}

describe('Workshop regional ingress', () => {
  it.each([
    ['/workshop/embed/opening-presets', 'opening-presets'],
    ['/workshop//zh/%65mbed/opening-presets/', 'opening-presets'],
    ['/workshop/configurations?tavernSurface=1', 'workshop-configurations'],
    ['/workshop/en/configurations/?tavernSurface=1&tavernSurface=0', 'workshop-configurations'],
  ] as const)('denies %s with the corresponding pre-ready document', async (path, route) => {
    const response = checkWorkshopRegionalIngress(request(path, 'cn'))!;
    expect(response.status).toBe(403);
    const html = await response.text();
    const script = html.match(/<script>([\s\S]+?)<\/script>/u)![1]!;
    const postMessage = vi.fn();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    runInNewContext(script, { window: { parent: { postMessage } }, document: doc });
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ route }) }), '*');
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'cache-control': 'no-store', 'cloudflare-cdn-cache-control': 'no-store', 'x-daoyuan-region-availability': 'restricted',
      'content-type': 'text/html; charset=utf-8', 'x-content-type-options': 'nosniff', vary: 'CF-IPCountry',
      'content-security-policy': `default-src 'none'; script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'; frame-ancestors * tauri://localhost`,
    });
  });

  it.each(['', '?foo=tavernSurface=1', '?tavernSurface=10', '?tavernSurface=0&tavernSurface=1'])(
    'redirects ordinary configuration visits that reach the Worker (%s)', (query) => {
      const response = checkWorkshopRegionalIngress(request('/workshop/zh/configurations' + query, 'CN'))!;
      expect(response.status).toBe(302);
      expect(Object.fromEntries(response.headers)).toMatchObject({
        location: 'https://status.daoyuan.mayuworld.com', 'cache-control': 'no-store', 'cloudflare-cdn-cache-control': 'no-store',
      });
    },
  );

  it('returns the embed denial headers without a body on HEAD', () => {
    const response = checkWorkshopRegionalIngress(request('/workshop/en/embed/opening-presets', 'CN', 'HEAD'))!;
    expect(response.status).toBe(403);
    expect(response.body).toBeNull();
  });

  it.each([
    ['/workshop/embed/opening-presets', 'US'], ['/workshop/configurations?tavernSurface=1', undefined],
    ['/workshop/%ff', 'CN'], ['/workshop/configurations/other?tavernSurface=1', 'CN'], ['/workshop/catalog', 'CN'],
  ] as const)('passes through %s for %s', (path, country) => {
    expect(checkWorkshopRegionalIngress(request(path, country))).toBeNull();
  });
});
