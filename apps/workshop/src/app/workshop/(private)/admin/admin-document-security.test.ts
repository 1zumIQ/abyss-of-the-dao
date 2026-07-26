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
    const configModuleUrl = new URL('../../../../../next.config.mjs', import.meta.url);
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

  it('wires the primary-only policy into every administration JSON service', () => {
    const primaryOnlyRuntimes = [
      source('../../api/admin/_lib/runtime-handlers.ts'),
      source('../../api/admin/packages/_lib/runtime-handlers.ts'),
      source('../../api/admin/packages/_lib/governance-runtime-handlers.ts'),
      source('../../api/admin/packages/_lib/release-runtime-handlers.ts'),
    ];
    for (const runtime of primaryOnlyRuntimes) {
      expect(runtime).toContain(
        'requirePrimarySession: requirePrimaryAdministrationSession',
      );
    }
    expect(source('../../api/admin/card-manifests/_lib/runtime-handlers.ts'))
      .toContain('requireAccess: requireCardManifestAdministrationAccess');
    expect(source('../../../../modules/administration/server/access-policy.ts'))
      .toContain('hasWorkshopPrimarySession(request, environment)');
  });
});
