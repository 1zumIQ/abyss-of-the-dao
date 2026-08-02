import { constants } from 'node:fs';
import {
  access,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

import { z } from 'zod';

import {
  cloudflareRuntimeSecretNames,
  isCloudflareVariable,
  isolatedCloudflareBuildEnvironment,
  localCloudflareBuildEnvironment,
  parseCloudflareDeploymentInput,
  readCloudflareDeploymentInput,
  type CloudflareDeploymentInput,
} from '../../environment/cloudflare-environment';
import {
  assertWorkshopDeploymentManifest,
  writeWorkshopDeploymentManifest,
  type WorkshopDeploymentContext,
  type WorkshopDeploymentProvider,
  type WorkshopDeploymentTarget,
} from '../contracts';

const generatedWranglerConfigSchema = z.looseObject({
  name: z.string(),
  keep_vars: z.literal(true),
  main: z.string(),
  assets: z.looseObject({
    directory: z.string(),
  }),
  vars: z.record(z.string(), z.unknown()),
  secrets: z.strictObject({
    required: z.array(z.string()),
  }),
  env: z.never().optional(),
});

type GeneratedWranglerConfig = z.infer<
  typeof generatedWranglerConfigSchema
>;

export {
  cloudflareRuntimeSecretNames,
  parseCloudflareDeploymentInput,
};

function expectedWorkerName(target: WorkshopDeploymentTarget): string {
  return target === 'production'
    ? 'daoyuan-workshop'
    : 'daoyuan-workshop-preview';
}

function artifactManifestPath(projectRoot: string): string {
  return resolve(projectRoot, 'dist/workshop-deployment.json');
}

function generatedWranglerConfigPath(projectRoot: string): string {
  return resolve(projectRoot, 'dist/server/wrangler.json');
}

export function cloudflareBuildsDeployArguments(projectRoot: string): string[] {
  return [
    'deploy',
    '--config',
    generatedWranglerConfigPath(projectRoot),
    '--cwd',
    projectRoot,
    '--strict',
    '--keep-vars',
  ];
}

function assertArtifactPath(
  baseDirectory: string,
  allowedRoot: string,
  path: string,
  description: string,
): string {
  const absolutePath = resolve(baseDirectory, path);
  const relativePath = relative(allowedRoot, absolutePath);
  if (relativePath.startsWith('..') || relativePath === '') {
    throw new Error(`Cloudflare ${description} path is invalid`);
  }
  return absolutePath;
}

export async function assertCloudflareDeploymentArtifact(
  projectRoot: string,
  target: WorkshopDeploymentTarget,
): Promise<GeneratedWranglerConfig> {
  let decoded: unknown;
  try {
    decoded = JSON.parse(
      await readFile(generatedWranglerConfigPath(projectRoot), 'utf8'),
    ) as unknown;
  } catch {
    throw new Error('Cloudflare Workshop deployment artifact is unavailable');
  }
  const parsed = generatedWranglerConfigSchema.safeParse(decoded);
  if (!parsed.success) {
    throw new Error('Generated Cloudflare Workshop configuration is invalid');
  }
  const config = parsed.data;
  const expectedSecrets = cloudflareRuntimeSecretNames[target];
  if (
    config.name !== expectedWorkerName(target)
    || config.vars.DAOYUAN_ENVIRONMENT !== target
    || config.vars.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true'
    || config.secrets.required.length !== expectedSecrets.length
    || new Set(config.secrets.required).size !== expectedSecrets.length
    || expectedSecrets.some((name) => !config.secrets.required.includes(name))
  ) {
    throw new Error('Generated Cloudflare Workshop configuration targets another selection');
  }

  const distRoot = resolve(projectRoot, 'dist');
  const serverRoot = resolve(distRoot, 'server');
  const mainPath = assertArtifactPath(
    serverRoot,
    serverRoot,
    config.main,
    'main',
  );
  const assetsPath = assertArtifactPath(
    serverRoot,
    distRoot,
    config.assets.directory,
    'assets',
  );
  await Promise.all([
    access(mainPath, constants.R_OK),
    access(assetsPath, constants.R_OK),
  ]).catch(() => {
    throw new Error('Cloudflare Workshop artifact files are unavailable');
  });
  return config;
}

function wranglerEnvironment(
  context: WorkshopDeploymentContext,
  input: CloudflareDeploymentInput,
): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...context.environment };
  for (const name of Object.keys(environment).filter(isCloudflareVariable)) {
    environment[name] = '';
  }
  environment.CLOUDFLARE_ACCOUNT_ID = input.accountId;
  if (input.apiToken) environment.CLOUDFLARE_API_TOKEN = input.apiToken;
  environment.CLOUDFLARE_INCLUDE_PROCESS_ENV = 'false';
  environment.CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV = 'false';
  environment.WRANGLER_LOG_PATH = join(tmpdir(), 'daoyuan-wrangler-logs');
  return environment;
}

async function runCloudflareWorkspaceBuild(
  context: WorkshopDeploymentContext,
  target: WorkshopDeploymentTarget,
  input: CloudflareDeploymentInput,
): Promise<void> {
  await context.runCommand(
    resolve(context.monorepoRoot, 'node_modules/.bin/turbo'),
    ['run', 'build', '--filter=@daoyuan/workshop...'],
    {
      cwd: context.monorepoRoot,
      environment: await isolatedCloudflareBuildEnvironment(
        context.projectRoot,
        context.environment,
        target,
        input,
      ),
    },
  );
}

async function publishCloudflareArtifact(
  context: WorkshopDeploymentContext,
  target: WorkshopDeploymentTarget,
  dryRun: boolean,
): Promise<void> {
  const input = await readCloudflareDeploymentInput(
    context.projectRoot,
    target,
    context.environment,
  );
  await assertWorkshopDeploymentManifest(
    artifactManifestPath(context.projectRoot),
    'cloudflare',
    target,
  );
  await assertCloudflareDeploymentArtifact(context.projectRoot, target);

  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), 'daoyuan-workshop-cloudflare-'),
  );
  const secretsPath = join(temporaryDirectory, 'secrets.json');
  await writeFile(
    secretsPath,
    `${JSON.stringify(input.runtimeSecrets)}\n`,
    { encoding: 'utf8', mode: 0o600 },
  );

  const environment = wranglerEnvironment(context, input);
  const wrangler = resolve(context.projectRoot, 'node_modules/.bin/wrangler');
  try {
    if (!dryRun) {
      await context.runCommand(
        wrangler,
        ['whoami', '--json', '--account', input.accountId],
        { cwd: context.projectRoot, environment },
      );
    }
    await context.runCommand(
      wrangler,
      [
        'deploy',
        '--config',
        generatedWranglerConfigPath(context.projectRoot),
        '--cwd',
        context.projectRoot,
        '--secrets-file',
        secretsPath,
        '--strict',
        ...(dryRun ? ['--dry-run'] : []),
      ],
      { cwd: context.projectRoot, environment },
    );
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

export async function publishCloudflareBuildsArtifact(
  context: WorkshopDeploymentContext,
  target: WorkshopDeploymentTarget,
): Promise<void> {
  const accountId = z.string().regex(/^[a-f0-9]{32}$/u).safeParse(
    context.environment.CLOUDFLARE_ACCOUNT_ID,
  );
  if (!accountId.success) {
    throw new Error('Cloudflare Workers Builds account selection is invalid');
  }
  await assertWorkshopDeploymentManifest(
    artifactManifestPath(context.projectRoot),
    'cloudflare',
    target,
  );
  await assertCloudflareDeploymentArtifact(context.projectRoot, target);
  await context.runCommand(
    resolve(context.projectRoot, 'node_modules/.bin/wrangler'),
    cloudflareBuildsDeployArguments(context.projectRoot),
    {
      cwd: context.projectRoot,
      environment: {
        ...context.environment,
        CLOUDFLARE_ACCOUNT_ID: accountId.data,
        CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
        CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
        WRANGLER_LOG_PATH: join(tmpdir(), 'daoyuan-wrangler-logs'),
      },
    },
  );
}

export const cloudflareDeploymentProvider: WorkshopDeploymentProvider =
  Object.freeze({
    async build(context, target) {
      const manifest = artifactManifestPath(context.projectRoot);
      await rm(manifest, { force: true });
      const environment = target === null
        ? await localCloudflareBuildEnvironment(
          context.projectRoot,
          context.environment,
        )
        : await isolatedCloudflareBuildEnvironment(
          context.projectRoot,
          context.environment,
          target,
        );

      await context.runCommand(
        resolve(context.monorepoRoot, 'node_modules/.bin/tsx'),
        [resolve(
          context.projectRoot,
          'tooling/environment/prepare-cloudflare-source.ts',
        )],
        { cwd: context.projectRoot, environment },
      );
      await context.runCommand(
        resolve(context.projectRoot, 'node_modules/.bin/vinext'),
        ['build'],
        { cwd: context.projectRoot, environment },
      );

      if (target !== null) {
        await assertCloudflareDeploymentArtifact(context.projectRoot, target);
        await writeWorkshopDeploymentManifest(manifest, 'cloudflare', target);
      }
    },

    async prepare(context, target) {
      const input = await readCloudflareDeploymentInput(
        context.projectRoot,
        target,
        context.environment,
      );
      await runCloudflareWorkspaceBuild(context, target, input);
      await assertWorkshopDeploymentManifest(
        artifactManifestPath(context.projectRoot),
        'cloudflare',
        target,
      );
    },

    async publish(context, target, options) {
      await publishCloudflareArtifact(context, target, options.dryRun);
    },
  });
