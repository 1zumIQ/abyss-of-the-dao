import { afterEach, describe, expect, it, vi } from 'vitest';

type HeaderRule = Readonly<{
  source: string;
  headers: readonly Readonly<{ key: string; value: string }>[];
}>;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Workshop embed document boundary', () => {
  it('allows framing only for embed documents and always disables indexing', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'false');
    vi.stubEnv('DAOYUAN_WORKSHOP_PLATFORM_PROVIDER', 'vercel');
    const configModuleUrl = new URL('../../../../../../next.config.mjs', import.meta.url);
    configModuleUrl.searchParams.set('embed-document-security', String(Date.now()));
    const configModule = await import(configModuleUrl.href) as {
      default: (
        phase: string,
        context: object,
      ) => Promise<{ headers(): Promise<readonly HeaderRule[]> }>;
    };
    const config = await configModule.default('phase-test', {});
    const rules = await config.headers();
    const embed = rules.find((rule) => rule.source === '/workshop/embed/:path*');

    expect(embed?.headers).toEqual([
      { key: 'Content-Security-Policy', value: 'frame-ancestors * tauri://localhost' },
      { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
    ]);
    expect(embed?.headers.some(
      (header) => header.key.toLowerCase() === 'x-frame-options',
    )).toBe(false);
  });
});
