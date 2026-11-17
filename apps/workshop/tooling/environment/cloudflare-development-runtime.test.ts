import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-dev-runtime-'));
    const devVarsPath = join(projectRoot, '.dev.vars');
    try {
      await withCloudflareDevelopmentVariables(
        projectRoot,
        developmentEnvironment(),
        async () => {
          const contents = await readFile(devVarsPath, 'utf8');
          expect(contents).toContain(
            "DAOYUAN_AUTH_ORIGIN='DAOYUAN_AUTH_ORIGIN-value'",
          );
        },
      );
      await expect(access(devVarsPath)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('cleans runtime variables when the action fails', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-dev-runtime-'));
    const devVarsPath = join(projectRoot, '.dev.vars');
    try {
      const failure = new Error('fixture failure');
      await expect(withCloudflareDevelopmentVariables(
        projectRoot,
        developmentEnvironment(),
        async () => {
          throw failure;
        },
      )).rejects.toBe(failure);
      await expect(access(devVarsPath)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('refuses to overwrite an existing runtime variables file', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-dev-runtime-'));
    const devVarsPath = join(projectRoot, '.dev.vars');
    try {
      await writeFile(devVarsPath, 'owned-by-developer\n', 'utf8');
      await expect(withCloudflareDevelopmentVariables(
        projectRoot,
        developmentEnvironment(),
        async () => undefined,
      )).rejects.toMatchObject({ cause: { code: 'EEXIST' } });
      await expect(readFile(devVarsPath, 'utf8')).resolves.toBe(
        'owned-by-developer\n',
      );
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
});
