import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Scripts zone headers', () => {
  it('keeps the entire test zone private, uncached, and CORS-readable', () => {
    const source = readFileSync('next.config.mjs', 'utf8');
    const layoutSource = readFileSync('src/app/layout.tsx', 'utf8');
    const proxySource = readFileSync('src/proxy.ts', 'utf8');

    expect(source).toContain("source: '/:path*'");
    expect(source).toContain("key: 'X-Daoyuan-Zone', value: 'scripts'");
    expect(source).toContain("key: 'Access-Control-Allow-Origin', value: '*'");
    expect(source).toContain("key: 'Access-Control-Allow-Methods', value: 'GET, HEAD, OPTIONS'");
    expect(source).toContain("key: 'Cache-Control', value: 'no-store'");
    expect(source).toContain("key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive'");
    expect(source).toContain("key: 'X-Content-Type-Options', value: 'nosniff'");
    expect(source).not.toContain('immutable');
    expect(source).not.toContain("source: '/widgets/:path*'");
    expect(layoutSource).toContain("import { connection } from 'next/server'");
    expect(layoutSource).toContain('await connection()');
    expect(proxySource).toContain("process.env.DAOYUAN_SCRIPTS_ZONE_ENABLED !== 'true'");
    expect(proxySource).toContain('status: 404');
    expect(proxySource).toContain('status: 204');
    expect(proxySource).toContain('status: 405');
    expect(proxySource).toContain("'Cache-Control': 'no-store'");
    expect(proxySource).not.toContain('/scripts-disabled');
  });
});
