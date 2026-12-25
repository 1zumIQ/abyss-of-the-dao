import { afterEach, describe, expect, it, vi } from 'vitest';

import { createIpBadgeResponse } from './response';

afterEach(() => vi.restoreAllMocks());

function requestWith(headers: HeadersInit): Request {
  return new Request('https://check-ip.mayuworld.com/', {
    headers,
  });
}

describe('IP badge response', () => {
  it('confirms a non-CN exit IP with its observed address and localized country', async () => {
    const response = createIpBadgeResponse(requestWith({
      'x-real-ip': '203.0.113.7',
      'x-vercel-ip-country': 'SG',
    }));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('cross-origin-resource-policy')).toBe('cross-origin');

    const svg = await response.text();
    expect(svg).toContain('203.0.113.7');
    expect(svg).toContain('SG Singapore');
    expect(svg).toContain('✓');
  });

  it.each(['XX', '', 'invalid'])('does not confirm an unknown country (%s)', async (country) => {
    for (const provider of ['cloudflare', 'vercel']) {
      const headers: Record<string, string> = provider === 'cloudflare'
        ? { 'cf-ray': '0123456789abcdef-NRT', 'cf-connecting-ip': '203.0.113.7' }
        : { 'x-real-ip': '203.0.113.7' };
      if (country) headers[provider === 'cloudflare' ? 'cf-ipcountry' : 'x-vercel-ip-country'] = country;
      const svg = await createIpBadgeResponse(requestWith(headers)).text();
      expect(svg).toContain('203.0.113.7');
      expect(svg).toContain('⚠');
      expect(svg).not.toContain('✓');
    }
  });

  it('warns about a CN exit IP', async () => {
    const response = createIpBadgeResponse(requestWith({
      'x-real-ip': '114.240.1.1',
      'x-vercel-ip-country': 'CN',
    }));

    const svg = await response.text();
    expect(svg).toContain('114.240.1.1');
    expect(svg).toContain('CN China');
    expect(svg).toContain('⚠');
  });

  it('prefers the original Cloudflare visitor over the proxy address', async () => {
    const response = createIpBadgeResponse(requestWith({
      'cf-connecting-ip': '198.51.100.24',
      'cf-ipcountry': 'JP',
      'cf-ray': '0123456789abcdef-NRT',
      'x-real-ip': '192.0.2.10',
      'x-vercel-ip-country': 'US',
    }));

    const svg = await response.text();
    expect(svg).toContain('198.51.100.24');
    expect(svg).toContain('JP Japan');
    expect(svg).not.toContain('192.0.2.10');
    expect(svg).not.toContain('US United States');
  });

  it('renders Chinese when explicitly requested with Accept-Language', async () => {
    const svg = await createIpBadgeResponse(requestWith({
      'x-real-ip': '203.0.113.7',
      'x-vercel-ip-country': 'SG',
      'accept-language': 'zh-CN, en;q=0.9',
    })).text();
    expect(svg).toContain('SG 新加坡');
  });

  it('ignores a malformed city header, which the badge never shows', async () => {
    const svg = await createIpBadgeResponse(requestWith({
      'x-real-ip': '203.0.113.7',
      'x-vercel-ip-country': 'SG',
      'x-vercel-ip-city': '%',
    })).text();
    expect(svg).toContain('SG Singapore');
  });

  it('returns a visible failure badge for a missing or malformed IP', async () => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const response = createIpBadgeResponse(requestWith({
      'x-real-ip': '203.0.113.7"><script>alert(1)</script>',
      'x-vercel-ip-country': 'SG',
    }));

    const svg = await response.text();
    expect(svg).toContain('✕');
    expect(svg).not.toContain('<script>');
    expect(warnings).toHaveBeenCalledOnce();
    expect(String(warnings.mock.calls[0]![0])).not.toContain('script');
  });

  it('records which Cloudflare address headers were missing or invalid without their values', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = createIpBadgeResponse(requestWith({
      'cf-ray': '0123456789abcdef-NRT',
      'cf-connecting-ip': 'not-an-address',
    }));

    expect(response.status).toBe(200);
    expect(await response.text()).toContain('✕');
    expect(errors).toHaveBeenCalledOnce();
    const line = String(errors.mock.calls[0]![0]);
    expect(line).not.toContain('not-an-address');
    expect(JSON.parse(line)).toEqual({
      event: 'check_ip_detection_failure',
      app: 'check-ip',
      operation: 'resolve_client_network',
      provider: 'cloudflare',
      sources: { 'cf-connecting-ipv6': 'missing', 'cf-connecting-ip': 'invalid', 'x-real-ip': 'missing' },
      rayId: '0123456789abcdef-NRT',
      failureId: response.headers.get('X-DaoYuan-Failure-Id'),
    });
    expect(response.headers.get('X-DaoYuan-Failure-Id')).toMatch(/^[0-9a-f-]{36}$/u);
  });
});
