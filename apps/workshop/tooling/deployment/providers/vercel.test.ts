import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { WorkshopCommandRunner } from '../contracts';
import { vercelDeploymentProvider } from './vercel';

const temporaryDirectories: string[] = [];
const cloudflareOnlyEnvironmentNames = [
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_API_KEY',
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_EMAIL',
  'CLOUDFLARE_ENV',
  'DAOYUAN_ENVIRONMENT',
  'DAOYUAN_WORKSHOP_DEPLOYMENT_ENV_FILE',
  'DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID',
  'DAOYUAN_WORKSHOP_R2_ACCOUNT_ID',
  'DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY',
  'DAOYUAN_WORKSHOP_UPLOAD_CALLBACK_HMAC_KEY',
] as const;

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map(
      (path) => rm(path, { recursive: true, force: true }),
    ),
  );
});

describe('Vercel Workshop deployment provider', () => {
  it('prebuilds the selected target before publishing that exact artifact', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-vercel-test-'));
    temporaryDirectories.push(projectRoot);
    const commands: string[][] = [];
    const commandEnvironments: NodeJS.ProcessEnv[] = [];
    const runCommand: WorkshopCommandRunner = async (
      _command,
      arguments_,
      options,
    ) => {
      commands.push([...arguments_]);
      commandEnvironments.push({ ...options.environment });
      if (arguments_[0] === 'build') {
        const outputDirectory = resolve(projectRoot, '.vercel/output');
        await mkdir(outputDirectory, { recursive: true });
        await writeFile(resolve(outputDirectory, 'config.json'), '{}\n');
      }
    };
    const context = {
      environment: {
        ...process.env,
        ...Object.fromEntries(cloudflareOnlyEnvironmentNames.map(
          (name) => [name, `fixture-${name}`],
        )),
      },
      projectRoot,
      monorepoRoot: projectRoot,
      runCommand,
    };

    await vercelDeploymentProvider.prepare(context, 'preview');
    await vercelDeploymentProvider.publish(context, 'preview', {
      dryRun: false,
    });

    expect(commands).toEqual([
      ['pull', '--yes', '--environment', 'preview'],
      ['build', '--yes', '--target', 'preview'],
      ['deploy', '--prebuilt', '--yes', '--target', 'preview'],
    ]);
    expect(commandEnvironments).toHaveLength(3);
    for (const environment of commandEnvironments) {
      expect(environment).toMatchObject({
        DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'vercel',
        DAOYUAN_WORKSHOP_DEPLOYMENT_TARGET: 'preview',
        VERCEL_ENV: 'preview',
      });
      for (const name of cloudflareOnlyEnvironmentNames) {
        expect(Object.hasOwn(environment, name)).toBe(false);
      }
    }
  });
});
