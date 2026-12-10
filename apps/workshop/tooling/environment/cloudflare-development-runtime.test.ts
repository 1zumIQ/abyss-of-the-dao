import { access, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  cloudflareRuntimeVariableNames,
  WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID_VARIABLE,
  WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN_VARIABLE,
} from './cloudflare-environment';
import { withCloudflareDevelopmentVariables } from './cloudflare-development-runtime';

function developmentEnvironment(): Readonly<Record<string, string>> {
  return {
    ...Object.fromEntries(
      cloudflareRuntimeVariableNames.preview.map((name) => [name, `${name}-value`]),
    ),
    [WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID_VARIABLE]: 'a'.repeat(32),
    [WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN_VARIABLE]: 'queue-token',
  };
}

describe('Cloudflare development runtime', () => {
  it('materializes runtime variables only for the action lifetime', async () => {
    const directory = await withCloudflareDevelopmentVariables(
      developmentEnvironment(),
      async (configPath) => {
        const directory = dirname(configPath);
        await expect(readFile(join(directory, '.dev.vars'), 'utf8')).resolves.toContain(
          "DAOYUAN_AUTH_ORIGIN='DAOYUAN_AUTH_ORIGIN-value'",
        );
        return directory;
      },
    );
    await expect(access(directory)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('cleans runtime variables when the action fails', async () => {
    let directory = '';
    const failure = new Error('fixture failure');
    await expect(withCloudflareDevelopmentVariables(
      developmentEnvironment(),
      async (configPath) => {
        directory = dirname(configPath);
        throw failure;
      },
    )).rejects.toBe(failure);
    await expect(access(directory)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('keeps overlapping launches on separate runtime files', async () => {
    const environment = developmentEnvironment();
    await withCloudflareDevelopmentVariables(environment, async (firstConfigPath) => {
      const firstVars = join(dirname(firstConfigPath), '.dev.vars');
      await withCloudflareDevelopmentVariables({
        ...environment,
        DAOYUAN_AUTH_ORIGIN: 'http://127.0.0.1:4000',
      }, async (secondConfigPath) => {
        await expect(readFile(join(dirname(secondConfigPath), '.dev.vars'), 'utf8')).resolves.toContain(
          "DAOYUAN_AUTH_ORIGIN='http://127.0.0.1:4000'",
        );
      });
      await expect(readFile(firstVars, 'utf8')).resolves.toContain(
        "DAOYUAN_AUTH_ORIGIN='DAOYUAN_AUTH_ORIGIN-value'",
      );
    });
  });
});
