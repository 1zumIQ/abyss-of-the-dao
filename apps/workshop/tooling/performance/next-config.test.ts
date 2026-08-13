import { afterEach, describe, expect, it, vi } from 'vitest';

const BUILD_ENVIRONMENT_NAMES = [
  'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
  'DAOYUAN_WORKSHOP_PLATFORM_PROVIDER',
  'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
  'DAOYUAN_WORKSHOP_ZONE_ENABLED',
  'VERCEL_ENV',
] as const;

type WorkshopNextConfigModule = Readonly<{
  default(
    phase: string,
    context: object,
  ): Promise<Readonly<{
    compiler?: Readonly<{
      define?: Readonly<Record<string, string>>;
    }>;
  }>>;
}>;

async function importNextConfig(label: string): Promise<WorkshopNextConfigModule> {
  const url = new URL('../../next.config.mjs', import.meta.url);
  url.searchParams.set('build-trust-test', `${label}-${Date.now()}-${Math.random()}`);
  return import(url.href) as Promise<WorkshopNextConfigModule>;
}

function clearBuildEnvironment(): void {
  for (const name of BUILD_ENVIRONMENT_NAMES) vi.stubEnv(name, undefined);
  vi.stubEnv('DAOYUAN_WORKSHOP_PLATFORM_PROVIDER', 'vercel');
}

afterEach(() => vi.unstubAllEnvs());

describe('Workshop Next build trust boundary', () => {
  it('keeps a secretless disabled verification build deterministic', async () => {
    clearBuildEnvironment();
    vi.stubEnv(
      'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
      '',
    );
    vi.stubEnv('DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN', '');
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'false');

    const configModule = await importNextConfig('secretless');
    const config = await configModule.default('phase-test', {});

    expect(config.compiler?.define).toMatchObject({
      'process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_PUBLIC_KEY_REGISTRY':
        '',
      'process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_CONTENT_BASE_URL':
        '',
    });
  });

  it('fails an enabled build closed when its Registry trust root is absent', async () => {
    clearBuildEnvironment();
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');

    await expect(importNextConfig('enabled-missing-trust')).rejects.toThrow(
      'Workshop Registry build trust root is invalid',
    );
  });

  it('does not replace a partially configured trust root with empty constants', async () => {
    clearBuildEnvironment();
    vi.stubEnv(
      'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
      '{}',
    );

    await expect(importNextConfig('partial-trust')).rejects.toThrow(
      'Workshop Registry build trust root is invalid',
    );
  });
});
