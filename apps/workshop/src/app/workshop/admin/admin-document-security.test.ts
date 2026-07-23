import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

type HeaderRule = Readonly<{
  source: string;
  headers: readonly Readonly<{ key: string; value: string }>[];
}>;

function source(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
}

afterEach(() => vi.unstubAllEnvs());

describe('Workshop administration document boundary', () => {
  it('applies one anti-framing policy before any administration page result', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'false');
    const configModuleUrl = new URL('../../../../next.config.mjs', import.meta.url);
    configModuleUrl.searchParams.set('admin-document-security', String(Date.now()));
    const configModule = await import(configModuleUrl.href) as {
      default: (
        phase: string,
        context: object,
      ) => Promise<{ headers(): Promise<readonly HeaderRule[]> }>;
    };
    const config = await configModule.default('phase-test', {});
    const rules = await config.headers();
    const administration = rules.find(
      (rule) => rule.source === '/workshop/admin/:path*',
    );

    expect(administration?.headers).toEqual([
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
      { key: 'X-Frame-Options', value: 'DENY' },
    ]);
    expect(rules.flatMap((rule) => rule.headers).filter(
      (header) => header.key.toLowerCase() === 'content-security-policy',
    )).toHaveLength(1);
  });

  it('requires primary authentication before every administration document service', () => {
    const generalPageData = source('./_lib/page-data.ts');
    const packagePageData = source('./_lib/package-governance-page-data.ts');
    const releasePageData = source('./_lib/package-release-governance-page-data.ts');

    expect(generalPageData.match(/requirePrimaryAdministrationSession\(/gu))
      .toHaveLength(4);
    expect(packagePageData.match(/requirePrimaryAdministrationSession\(/gu))
      .toHaveLength(1);
    expect(releasePageData.match(/requirePrimaryAdministrationSession\(/gu))
      .toHaveLength(1);
  });
});
