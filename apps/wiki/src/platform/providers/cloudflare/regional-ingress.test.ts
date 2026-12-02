import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { checkWikiRegionalIngress } from './regional-ingress';

function request(path: string, country?: unknown, method = 'GET') {
  return Object.assign(new Request('https://daoyuan.mayuworld.com' + path, { method }), { cf: { country } });
}

describe('Wiki regional ingress', () => {
  it('gives registry clients a readable, uncacheable terminal result', async () => {
    const response = checkWikiRegionalIngress(request('/applause-character-registry.json', 'cn'))!;
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'region_unavailable' });
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'cloudflare-cdn-cache-control': 'no-store',
      'access-control-allow-origin': '*', 'access-control-expose-headers': 'X-Daoyuan-Region-Availability',
      'x-daoyuan-region-availability': 'restricted', 'x-content-type-options': 'nosniff', vary: 'CF-IPCountry',
    });
  });

  it.each(['/embed/applause', '/en/embed/applause', '/zh//%65mbed/applause/'])(
    'allows only the returned denial script at %s', async (path) => {
      const response = checkWikiRegionalIngress(request(path, 'CN'))!;
      expect(response.status).toBe(403);
      const html = await response.text();
      const script = html.match(/<script>([\s\S]+?)<\/script>/u)![1]!;
      expect(response.headers.get('content-security-policy')).toBe(`default-src 'none'; script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'; frame-ancestors * tauri://localhost`);
      expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    },
  );

  it.each(['/applause-character-registry.json', '/embed/applause'])('returns only the denial headers for HEAD %s', (path) => {
    const response = checkWikiRegionalIngress(request(path, 'CN', 'HEAD'))!;
    expect(response.status).toBe(403);
    expect(response.body).toBeNull();
  });

  it.each([
    ['/applause-character-registry.json', 'US'], ['/applause-character-registry.json', undefined],
    ['/en/applause-character-registry.json', 'CN'], ['/applause-character-registry.json/', 'CN'],
    ['/%61pplause-character-registry.json', 'CN'], ['/embed/applause', 'US'], ['/embed/applause', undefined], ['/embed/applause', 1],
    ['/zh/embed/applause/other', 'CN'], ['/ordinary', 'CN'], ['/%ff/embed/applause', 'CN'],
  ])('passes through %s for %s', (path, country) => {
    expect(checkWikiRegionalIngress(request(String(path), country))).toBeNull();
  });
});
