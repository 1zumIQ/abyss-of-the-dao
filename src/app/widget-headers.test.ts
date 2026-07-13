import { readFileSync } from 'node:fs';

describe('script public headers', () => {
  it('keeps the dedicated applause page embeddable while retaining nosniff', () => {
    const source = readFileSync('next.config.mjs', 'utf8');

    expect(source).toContain("source: '/embed/applause/:version'");
    expect(source).toContain("value: 'frame-ancestors *'");
    expect(source).toContain("key: 'X-Content-Type-Options'");
  });

  it('configures shared script headers before cache-specific overrides', () => {
    const source = readFileSync('next.config.mjs', 'utf8');
    const sharedRuleIndex = source.indexOf("source: '/scripts/:path*'");
    const latestRuleIndex = source.indexOf("source: '/scripts/:channel(prod|preview)/latest/:path*'");
    const releaseRuleIndex = source.indexOf("source: '/scripts/:channel(prod|preview)/releases/:releaseId/:path*'");
    const fixtureRuleIndex = source.indexOf("source: '/scripts/fixture.html'");

    expect(sharedRuleIndex).toBeGreaterThanOrEqual(0);
    expect(latestRuleIndex).toBeGreaterThan(sharedRuleIndex);
    expect(releaseRuleIndex).toBeGreaterThan(sharedRuleIndex);
    expect(fixtureRuleIndex).toBeGreaterThan(sharedRuleIndex);
    expect(source).toContain("key: 'Access-Control-Allow-Origin'");
    expect(source).toContain("value: '*'");
    expect(source).toContain("key: 'Access-Control-Allow-Methods'");
    expect(source).toContain("value: 'GET, HEAD, OPTIONS'");
    expect(source).toContain("key: 'X-Content-Type-Options'");
    expect(source).toContain("value: 'nosniff'");
    expect(source).toContain("value: 'public, max-age=31536000, immutable'");
    expect(source).toContain("value: 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400'");
    expect(source).toContain("value: 'no-store'");
    expect(source).toContain("key: 'X-Robots-Tag'");
    expect(source).toContain("value: 'noindex, nofollow, noarchive'");
    expect(source).not.toContain("source: '/widgets/:path*'");
    expect(source).not.toMatch(/source: '\/scripts\/fixture\.html'[\s\S]*?immutable/);
  });
});
