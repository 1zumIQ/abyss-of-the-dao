import { readFileSync } from 'node:fs';

describe('widget public headers', () => {
  it('configures shared widget headers before cache-specific overrides', () => {
    const source = readFileSync('next.config.mjs', 'utf8');
    const sharedRuleIndex = source.indexOf("source: '/widgets/:path*'");
    const latestRuleIndex = source.indexOf("source: '/widgets/term-index/latest.json'");
    const versionRuleIndex = source.indexOf("source: '/widgets/term-index/:version(v\\\\d+).json'");
    const scriptRuleIndex = source.indexOf("source: '/widgets/daoyuan-term-widget.js'");
    const runtimeScriptRuleIndex = source.indexOf("source: '/widgets/daoyuan-term-widget.runtime.js'");
    const fixtureRuleIndex = source.indexOf("source: '/widgets/fixture.html'");

    expect(sharedRuleIndex).toBeGreaterThanOrEqual(0);
    expect(latestRuleIndex).toBeGreaterThan(sharedRuleIndex);
    expect(versionRuleIndex).toBeGreaterThan(sharedRuleIndex);
    expect(scriptRuleIndex).toBeGreaterThan(sharedRuleIndex);
    expect(runtimeScriptRuleIndex).toBeGreaterThan(sharedRuleIndex);
    expect(fixtureRuleIndex).toBeGreaterThan(sharedRuleIndex);
    expect(source).toContain("key: 'Access-Control-Allow-Origin'");
    expect(source).toContain("value: '*'");
    expect(source).toContain("key: 'Access-Control-Allow-Methods'");
    expect(source).toContain("value: 'GET, HEAD, OPTIONS'");
    expect(source).toContain("key: 'X-Content-Type-Options'");
    expect(source).toContain("value: 'nosniff'");
    expect(source).toContain("value: 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400'");
    expect(source).toContain("value: 'public, max-age=31536000, immutable'");
    expect(source).toContain("value: 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400'");
    expect(source).toContain("value: 'no-store'");
    expect(source).not.toMatch(/source: '\/widgets\/fixture\.html'[\s\S]*?immutable/);
  });
});
