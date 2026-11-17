import { afterEach, describe, expect, it, vi } from 'vitest';

const BUILD_ENVIRONMENT_NAMES = [
  'DAOYUAN_ENVIRONMENT',
  'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
  'DAOYUAN_WORKSHOP_PLATFORM_PROVIDER',
  'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
  'DAOYUAN_WORKSHOP_ZONE_ENABLED',
] as const;

type WorkshopNextConfigModule = Readonly<{
  default: Readonly<{
    compiler?: Readonly<{
      define?: Readonly<Record<string, string>>;
    }>;
  }>;
}>;

async function importNextConfig(label: string): Promise<WorkshopNextConfigModule> {
  const url = new URL('../../../next.config.mjs', import.meta.url);
  url.searchParams.set('build-trust-test', `${label}-${Date.now()}-${Math.random()}`);
  return import(url.href) as Promise<WorkshopNextConfigModule>;
}

function clearBuildEnvironment(): void {
  for (const name of BUILD_ENVIRONMENT_NAMES) vi.stubEnv(name, undefined);
  vi.stubEnv('DAOYUAN_WORKSHOP_PLATFORM_PROVIDER', 'cloudflare');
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

    const { default: config } = await importNextConfig('secretless');

    expect(config.compiler?.define).toMatchObject({
      'process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_PUBLIC_KEY_REGISTRY':
        '',
      'process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_CONTENT_BASE_URL':
        '',
    });
  });

  // The build fails with a plain operator error (no code); its message is what the
  // build log shows, so these tests pin it to tell it from other config failures.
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
