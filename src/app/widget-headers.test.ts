import { readFileSync } from 'node:fs';

describe('widget public headers', () => {
  it('configures CORS headers for widget assets', () => {
    const source = readFileSync('next.config.mjs', 'utf8');

    expect(source).toContain("source: '/widgets/:path*'");
    expect(source).toContain("key: 'Access-Control-Allow-Origin'");
    expect(source).toContain("value: '*'");
    expect(source).toContain("key: 'Access-Control-Allow-Methods'");
    expect(source).toContain("value: 'GET, HEAD, OPTIONS'");
    expect(source).toContain("key: 'X-Content-Type-Options'");
    expect(source).toContain("value: 'nosniff'");
  });
});
