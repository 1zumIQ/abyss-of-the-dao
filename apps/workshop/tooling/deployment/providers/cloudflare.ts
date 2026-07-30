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
import { parseEnv } from 'node:util';

import { z } from 'zod';

import {
  assertWorkshopDeploymentManifest,
  writeWorkshopDeploymentManifest,
  type WorkshopDeploymentContext,
  type WorkshopDeploymentProvider,
  type WorkshopDeploymentTarget,
} from '../contracts';

const sharedRuntimeSecretNames = Object.freeze([
  'APPLAUSE_IP_HMAC_SECRET',
  'DAOYUAN_AUTH_ORIGIN',
  'DAOYUAN_AUTH_SESSION_SECRET',
  'DAOYUAN_WORKSHOP_DISCORD_SUBJECT_HMAC_KEYRING',
  'DAOYUAN_WORKSHOP_DYMOD_SIGNING_KEYRING',
  'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
  'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
  'DAOYUAN_WORKSHOP_PUBLISHER_HMAC_KEY',
  'DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID',
  'DAOYUAN_WORKSHOP_R2_ACCOUNT_ID',
  'DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY',
  'DAOYUAN_WORKSHOP_UPLOAD_CALLBACK_HMAC_KEY',
  'KV_REST_API_TOKEN',
  'KV_REST_API_URL',
  'PUBLIC_SITE_ORIGIN',
] as const);

export const cloudflareRuntimeSecretNames = Object.freeze({
  preview: Object.freeze([
    ...sharedRuntimeSecretNames,
    'DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET',
    'STORAGE_PREVIEW_DATABASE_URL',
  ]),
  production: Object.freeze([
    ...sharedRuntimeSecretNames,
    'CRON_SECRET',
    'DAOYUAN_PRODUCTION_READINESS_SECRET',
    'STORAGE_PROD_DATABASE_URL',
  ]),
} as const);

type CloudflareRuntimeSecretName =
  typeof cloudflareRuntimeSecretNames[
    keyof typeof cloudflareRuntimeSecretNames
  ][number];

export type CloudflareDeploymentInput = Readonly<{
  accountId: string;
  apiToken: string | null;
  runtimeSecrets: Readonly<Record<string, string>>;
}>;

const accountIdSchema = z.string().regex(/^[a-f0-9]{32}$/u);
const nonEmptyValueSchema = z.string()
  .min(1)
  .max(65_536)
  .refine((value) => !value.includes('\0'));
const canonicalHttpsOriginSchema = z.url().max(2_048).superRefine(
  (value, context) => {
    const url = new URL(value);
    if (
      url.protocol !== 'https:'
      || url.origin !== value
      || url.username !== ''
      || url.password !== ''
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Expected one canonical HTTPS origin',
      });
    }
  },
);
const pooledPostgresUrlSchema = z.string().superRefine((value, context) => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    context.addIssue({ code: 'custom', message: 'Expected a PostgreSQL URL' });
    return;
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol)
    || !url.username
    || !url.password
    || !url.hostname.includes('-pooler.')
    || url.pathname === '/'
    || url.hash
  ) {
    context.addIssue({ code: 'custom', message: 'Expected a pooled PostgreSQL URL' });
  }
});

const generatedWranglerConfigSchema = z.looseObject({
  name: z.string(),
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

const deploymentVariablePrefixes = Object.freeze([
  'APPLAUSE_',
  'BLOB_',
  'CLOUDFLARE_',
  'DAOYUAN_',
  'KV_',
  'STORAGE_',
  'VERCEL_',
  'WORKSHOP_',
]);

function formatInvalidVariables(variables: readonly string[]): string {
  return `Invalid Cloudflare Workshop deployment input:\n${
    [...new Set(variables)].sort().map((name) => `- ${name}`).join('\n')
  }`;
}

function parseRequiredValue(
  values: Readonly<Record<string, string | undefined>>,
  name: CloudflareRuntimeSecretName,
  invalidVariables: string[],
): string {
  const parsed = nonEmptyValueSchema.safeParse(values[name]);
  if (!parsed.success) {
    invalidVariables.push(name);
    return '';
  }
  return parsed.data;
}

export function parseCloudflareDeploymentInput(
  target: WorkshopDeploymentTarget,
  values: Readonly<Record<string, string | undefined>>,
): CloudflareDeploymentInput {
  const invalidVariables: string[] = [];
  const accountId = accountIdSchema.safeParse(values.CLOUDFLARE_ACCOUNT_ID);
  if (!accountId.success) invalidVariables.push('CLOUDFLARE_ACCOUNT_ID');
  const exactAccountId = accountId.success ? accountId.data : '';

  const runtimeSecrets = Object.fromEntries(
    cloudflareRuntimeSecretNames[target].map((name) => [
      name,
      parseRequiredValue(values, name, invalidVariables),
    ]),
  ) as Record<CloudflareRuntimeSecretName, string>;

  const runtimeEnvironment = values.DAOYUAN_ENVIRONMENT;
  if (
    runtimeEnvironment !== undefined
    && runtimeEnvironment !== ''
    && runtimeEnvironment !== target
  ) {
    invalidVariables.push('DAOYUAN_ENVIRONMENT');
  }

  for (const name of [
    'DAOYUAN_AUTH_ORIGIN',
    'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
    'KV_REST_API_URL',
    'PUBLIC_SITE_ORIGIN',
  ] as const) {
    if (!canonicalHttpsOriginSchema.safeParse(runtimeSecrets[name]).success) {
      invalidVariables.push(name);
    }
  }
  if (runtimeSecrets.DAOYUAN_AUTH_ORIGIN !== runtimeSecrets.PUBLIC_SITE_ORIGIN) {
    invalidVariables.push('DAOYUAN_AUTH_ORIGIN', 'PUBLIC_SITE_ORIGIN');
  }
  if (
    runtimeSecrets.DAOYUAN_WORKSHOP_R2_ACCOUNT_ID !== exactAccountId
  ) {
    invalidVariables.push('DAOYUAN_WORKSHOP_R2_ACCOUNT_ID');
  }

  const databaseVariable = target === 'production'
    ? 'STORAGE_PROD_DATABASE_URL'
    : 'STORAGE_PREVIEW_DATABASE_URL';
  if (!pooledPostgresUrlSchema.safeParse(runtimeSecrets[databaseVariable]).success) {
    invalidVariables.push(databaseVariable);
  }

  if (invalidVariables.length > 0) {
    throw new Error(formatInvalidVariables(invalidVariables));
  }

  const apiToken = values.CLOUDFLARE_API_TOKEN;
  return Object.freeze({
    accountId: exactAccountId,
    apiToken: typeof apiToken === 'string' && apiToken.length > 0
      ? apiToken
      : null,
    runtimeSecrets: Object.freeze(runtimeSecrets),
  });
}

async function readOptionalEnvironmentFile(
  path: string,
  required: boolean,
): Promise<Record<string, string>> {
  try {
    return Object.fromEntries(
      Object.entries(parseEnv(await readFile(path, 'utf8'))).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' && !required) {
      return {};
    }
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`Cloudflare deployment input file is unavailable: ${path}`);
    }
    throw error;
  }
}

async function readCloudflareDeploymentInput(
  context: WorkshopDeploymentContext,
  target: WorkshopDeploymentTarget,
): Promise<CloudflareDeploymentInput> {
  const configuredPath = context.environment
    .DAOYUAN_WORKSHOP_DEPLOYMENT_ENV_FILE;
  const inputPath = configuredPath
    ? resolve(context.projectRoot, configuredPath)
    : resolve(context.projectRoot, `.env.cloudflare.${target}`);
  const fileEnvironment = await readOptionalEnvironmentFile(
    inputPath,
    configuredPath !== undefined && configuredPath !== '',
  );
  const processEnvironment = Object.fromEntries(
    Object.entries(context.environment).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
  return parseCloudflareDeploymentInput(target, {
    ...fileEnvironment,
    ...processEnvironment,
  });
}

function isDeploymentVariable(name: string): boolean {
  return deploymentVariablePrefixes.some((prefix) => name.startsWith(prefix));
}

async function namesFromLocalEnvironmentFiles(
  projectRoot: string,
): Promise<ReadonlySet<string>> {
  const names = new Set<string>();
  await Promise.all([
    '.env.production.local',
    '.env.local',
    '.env.production',
    '.env',
  ].map(async (filename) => {
    try {
      const values = parseEnv(await readFile(resolve(projectRoot, filename), 'utf8'));
      for (const name of Object.keys(values)) names.add(name);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }));
  return names;
}

async function cleanCloudflareBuildEnvironment(
  context: WorkshopDeploymentContext,
): Promise<NodeJS.ProcessEnv> {
  const environment: NodeJS.ProcessEnv = { ...context.environment };
  const localNames = await namesFromLocalEnvironmentFiles(context.projectRoot);
  for (const name of new Set([
    ...Object.keys(environment).filter(isDeploymentVariable),
    ...localNames,
  ])) {
    environment[name] = '';
  }
  return environment;
}

async function isolatedCloudflareBuildEnvironment(
  context: WorkshopDeploymentContext,
  target: WorkshopDeploymentTarget,
  input?: CloudflareDeploymentInput,
): Promise<NodeJS.ProcessEnv> {
  const environment = await cleanCloudflareBuildEnvironment(context);
  const selectedValues = input?.runtimeSecrets ?? Object.fromEntries(
    cloudflareRuntimeSecretNames[target].flatMap((name) => {
      const value = context.environment[name];
      return typeof value === 'string' ? [[name, value]] : [];
    }),
  );
  Object.assign(environment, selectedValues, {
    DAOYUAN_ENVIRONMENT: target,
    DAOYUAN_WORKSHOP_DEPLOYMENT_TARGET: target,
    DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    CLOUDFLARE_ENV: target,
    // `secrets.required` only admits the target allowlist. The surrounding
    // environment has already been isolated, so Wrangler can validate those
    // exact values without loading unrelated shell or dotenv variables.
    CLOUDFLARE_INCLUDE_PROCESS_ENV: 'true',
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
  });
  return environment;
}

async function localCloudflareBuildEnvironment(
  context: WorkshopDeploymentContext,
): Promise<NodeJS.ProcessEnv> {
  return Object.assign(await cleanCloudflareBuildEnvironment(context), {
    DAOYUAN_ENVIRONMENT: 'development',
    DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false',
    CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
  });
}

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
  for (const name of Object.keys(environment).filter(isDeploymentVariable)) {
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
        context,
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
  const input = await readCloudflareDeploymentInput(context, target);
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

export const cloudflareDeploymentProvider: WorkshopDeploymentProvider =
  Object.freeze({
    async build(context, target) {
      const manifest = artifactManifestPath(context.projectRoot);
      await rm(manifest, { force: true });
      const environment = target === null
        ? await localCloudflareBuildEnvironment(context)
        : await isolatedCloudflareBuildEnvironment(context, target);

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
      const input = await readCloudflareDeploymentInput(context, target);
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
