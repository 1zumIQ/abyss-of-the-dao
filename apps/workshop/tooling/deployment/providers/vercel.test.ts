import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { WorkshopCommandRunner } from '../contracts';
import { vercelDeploymentProvider } from './vercel';

const temporaryDirectories: string[] = [];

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
    const runCommand: WorkshopCommandRunner = async (
      _command,
      arguments_,
    ) => {
      commands.push([...arguments_]);
      if (arguments_[0] === 'build') {
        const outputDirectory = resolve(projectRoot, '.vercel/output');
        await mkdir(outputDirectory, { recursive: true });
        await writeFile(resolve(outputDirectory, 'config.json'), '{}\n');
      }
    };
    const context = {
      environment: { ...process.env },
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
  });
});
