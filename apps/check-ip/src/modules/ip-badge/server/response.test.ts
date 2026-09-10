import { describe, expect, it } from 'vitest';

import { createIpBadgeResponse } from './response';

function requestWith(headers: HeadersInit): Request {
  return new Request('https://check-ip.mayuworld.com/', {
    headers,
  });
}

describe('IP badge response', () => {
  it('renders the Vercel-observed exit IP and localized country with green badge for non-CN IP', async () => {
    const response = createIpBadgeResponse(requestWith({
      'x-real-ip': '203.0.113.7',
      'x-vercel-ip-country': 'SG',
    }));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('cross-origin-resource-policy')).toBe('cross-origin');

    const svg = await response.text();
    expect(svg).toContain('mayuworld.com');
    expect(svg).toContain('path fill="#c0a060"');
    expect(svg).not.toContain('<image');
    expect(svg).toContain('203.0.113.7');
    expect(svg).toContain('SG 新加坡');
    expect(svg).toContain('#10b981');
  });

  it.each(['XX', '', 'invalid'])('does not confirm an unknown country (%s)', async (country) => {
    for (const provider of ['cloudflare', 'vercel']) {
      const headers: Record<string, string> = provider === 'cloudflare'
        ? { 'cf-ray': '0123456789abcdef-NRT', 'cf-connecting-ip': '203.0.113.7' }
        : { 'x-real-ip': '203.0.113.7' };
      if (country) headers[provider === 'cloudflare' ? 'cf-ipcountry' : 'x-vercel-ip-country'] = country;
      const svg = await createIpBadgeResponse(requestWith(headers)).text();
      expect(svg).toContain('203.0.113.7');
      expect(svg).toContain('未知地区');
      expect(svg).toContain('⚠');
      expect(svg).not.toContain('✓');
    }
  });

  it('renders amber warning badge for CN exit IP', async () => {
    const response = createIpBadgeResponse(requestWith({
      'x-real-ip': '114.240.1.1',
      'x-vercel-ip-country': 'CN',
    }));

    const svg = await response.text();
    expect(svg).toContain('mayuworld.com');
    expect(svg).toContain('114.240.1.1');
    expect(svg).toContain('CN 中国');
    expect(svg).toContain('#d97706');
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
    expect(svg).toContain('JP 日本');
    expect(svg).not.toContain('192.0.2.10');
    expect(svg).not.toContain('US 美国');
  });

  it('returns a visible failure badge for a missing or malformed IP', async () => {
    const response = createIpBadgeResponse(requestWith({
      'x-real-ip': '203.0.113.7"><script>alert(1)</script>',
      'x-vercel-ip-country': 'SG',
    }));

    const svg = await response.text();
    expect(svg).toContain('mayuworld.com');
    expect(svg).toContain('检测失败');
    expect(svg).toContain('#dc2626');
    expect(svg).not.toContain('<script>');
  });
});
