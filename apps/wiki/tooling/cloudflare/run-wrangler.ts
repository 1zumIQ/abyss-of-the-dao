import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';

import { parse as parseJsonc } from 'jsonc-parser';
import { z } from 'zod';

import { validateRuntimeEnvironment } from '../runtime/validate-runtime-env';

const projectRoot = resolve(import.meta.dirname, '../..');
const monorepoRoot = resolve(projectRoot, '../..');

const deploymentTargetSchema = z.enum(['preview', 'production']);
const actionSchema = z.enum([
  'build',
  'upload',
  'check',
  'deploy',
  'rollback',
  'builds-build',
  'builds-deploy',
]);
const nonEmptyStringSchema = z.string().min(1).refine((value) => value.trim() === value);
const customDomainRoutesSchema = z.tuple([
  z.strictObject({
    pattern: z.string(),
    custom_domain: z.literal(true),
  }),
]);
const bareHttpsOriginSchema = z.url().refine((value) => {
  const url = new URL(value);
  return url.protocol === 'https:'
    && url.origin === value
    && !url.username
    && !url.password
    && url.pathname === '/'
    && !url.search
    && !url.hash;
}, 'Expected a bare HTTPS origin');
const readinessSecretSchema = z.base64url().superRefine((value, context) => {
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.byteLength !== 32 || decoded.toString('base64url') !== value) {
    context.addIssue({
      code: 'custom',
      message: 'Expected a canonical 32-byte Base64URL value',
    });
  }
});

const workersBuildInputSchema = z.strictObject({
  CLOUDFLARE_ACCOUNT_ID: z.string().regex(/^[a-f0-9]{32}$/u),
  DAOYUAN_ENVIRONMENT: deploymentTargetSchema,
  DAOYUAN_WIKI_PLATFORM_PROVIDER: z.literal('cloudflare'),
  DAOYUAN_ASSET_ORIGIN: bareHttpsOriginSchema,
  DAOYUAN_ENABLE_AGENT_FRIENDLY: z.literal('true'),
  NEXT_PUBLIC_SITE_URL: bareHttpsOriginSchema,
  NEXT_PUBLIC_CANONICAL_ORIGIN: bareHttpsOriginSchema,
  NEXT_PUBLIC_LEGACY_ORIGINS: z.literal(''),
  APPLAUSE_ALLOWED_ORIGINS: z.literal(''),
  CLOUDFLARE_WEB_ANALYTICS_TOKEN: nonEmptyStringSchema,
});

const deploymentInputSchema = z.strictObject({
  CLOUDFLARE_ACCOUNT_ID: z.string().regex(/^[a-f0-9]{32}$/u),
  DAOYUAN_ENVIRONMENT: deploymentTargetSchema,
  DAOYUAN_AUTH_ORIGIN: bareHttpsOriginSchema,
  DAOYUAN_DISCORD_CLIENT_ID: nonEmptyStringSchema,
  DAOYUAN_DISCORD_CLIENT_SECRET: nonEmptyStringSchema,
  DAOYUAN_AUTH_SESSION_SECRET: nonEmptyStringSchema,
  APPLAUSE_IP_HMAC_SECRET: nonEmptyStringSchema,
  DAOYUAN_PRODUCTION_READINESS_SECRET: readinessSecretSchema.optional(),
  KV_REST_API_URL: bareHttpsOriginSchema,
  KV_REST_API_TOKEN: nonEmptyStringSchema,
  NEXT_PUBLIC_SITE_URL: bareHttpsOriginSchema,
  NEXT_PUBLIC_CANONICAL_ORIGIN: bareHttpsOriginSchema,
  NEXT_PUBLIC_LEGACY_ORIGINS: z.literal(''),
  APPLAUSE_ALLOWED_ORIGINS: z.literal(''),
  DAOYUAN_SCRIPTS_ZONE_ENABLED: z.literal('true').optional(),
  SCRIPTS_ZONE_ORIGIN: bareHttpsOriginSchema.optional(),
  DAOYUAN_ASSET_ORIGIN: bareHttpsOriginSchema,
  DAOYUAN_ENABLE_AGENT_FRIENDLY: z.literal('true'),
  CLOUDFLARE_WEB_ANALYTICS_TOKEN: nonEmptyStringSchema,
});

type DeploymentTarget = z.infer<typeof deploymentTargetSchema>;
type DeploymentInput = z.infer<typeof deploymentInputSchema>;
type WorkersBuildInput = z.infer<typeof workersBuildInputSchema>;
type WranglerConfig = Record<string, unknown> & {
  env?: Record<string, Record<string, unknown>>;
  assets?: Record<string, unknown>;
  routes?: unknown;
};

function formatInvalidVariables(variables: readonly string[]): string {
  return `Invalid Cloudflare deployment input:\n${
    variables.map((variable) => `- ${variable}`).join('\n')
  }`;
}

function customDomainOrigin(config: WranglerConfig): string {
  const routes = customDomainRoutesSchema.safeParse(config.routes);
  if (!routes.success) {
    throw new Error('Expected exactly one Wrangler custom domain route.');
  }
  const [route] = routes.data;
  const parsed = bareHttpsOriginSchema.safeParse(`https://${route.pattern}`);
  if (!parsed.success) {
    throw new Error('Wrangler custom domain route is invalid.');
  }
  return parsed.data;
}

export function deploymentOriginFromWranglerConfig(
  target: DeploymentTarget,
  config: WranglerConfig,
): string {
  const targetConfig = target === 'preview' ? config.env?.preview : config;
  if (!targetConfig) {
    throw new Error(`Wrangler config does not define ${target}.`);
  }
  return customDomainOrigin(targetConfig);
}

export function parseDeploymentInput(
  target: DeploymentTarget,
  value: unknown,
  expectedOrigin: string,
): DeploymentInput {
  const parsed = deploymentInputSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(formatInvalidVariables(
      [...new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? 'input')))],
    ));
  }

  const input = parsed.data;
  const invalidVariables: string[] = [];
  if (input.DAOYUAN_ENVIRONMENT !== target) invalidVariables.push('DAOYUAN_ENVIRONMENT');
  if (input.DAOYUAN_AUTH_ORIGIN !== expectedOrigin) invalidVariables.push('DAOYUAN_AUTH_ORIGIN');
  if (input.NEXT_PUBLIC_SITE_URL !== expectedOrigin) invalidVariables.push('NEXT_PUBLIC_SITE_URL');
  if (input.NEXT_PUBLIC_CANONICAL_ORIGIN !== expectedOrigin) {
    invalidVariables.push('NEXT_PUBLIC_CANONICAL_ORIGIN');
  }
  if (target === 'production' && !input.DAOYUAN_PRODUCTION_READINESS_SECRET) {
    invalidVariables.push('DAOYUAN_PRODUCTION_READINESS_SECRET');
  }
  if (input.DAOYUAN_SCRIPTS_ZONE_ENABLED === 'true' && !input.SCRIPTS_ZONE_ORIGIN) {
    invalidVariables.push('SCRIPTS_ZONE_ORIGIN');
  }
  if (!input.DAOYUAN_SCRIPTS_ZONE_ENABLED && input.SCRIPTS_ZONE_ORIGIN) {
    invalidVariables.push('SCRIPTS_ZONE_ORIGIN');
  }
  invalidVariables.push(
    ...validateRuntimeEnvironment({
      ...input,
      DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
    }).map(({ variable }) => variable),
  );
  if (invalidVariables.length > 0) {
    throw new Error(formatInvalidVariables([...new Set(invalidVariables)]));
  }
  return input;
}

export const SECRET_VARIABLES = [
  'APPLAUSE_IP_HMAC_SECRET',
  'DAOYUAN_AUTH_SESSION_SECRET',
  'DAOYUAN_DISCORD_CLIENT_SECRET',
  'DAOYUAN_PRODUCTION_READINESS_SECRET',
  'KV_REST_API_TOKEN',
] as const satisfies readonly (keyof DeploymentInput)[];

const secretVariableNames: ReadonlySet<string> = new Set(SECRET_VARIABLES);

function requiredSecretVariables(target: DeploymentTarget): readonly string[] {
  return target === 'production'
    ? SECRET_VARIABLES
    : SECRET_VARIABLES.filter(
      (name) => name !== 'DAOYUAN_PRODUCTION_READINESS_SECRET',
    );
}

export function parseWorkersBuildInput(
  target: DeploymentTarget,
  environment: Readonly<Record<string, string | undefined>>,
): WorkersBuildInput {
  const parsed = workersBuildInputSchema.safeParse({
    CLOUDFLARE_ACCOUNT_ID: environment.CLOUDFLARE_ACCOUNT_ID,
    DAOYUAN_ENVIRONMENT: environment.DAOYUAN_ENVIRONMENT,
    DAOYUAN_WIKI_PLATFORM_PROVIDER:
      environment.DAOYUAN_WIKI_PLATFORM_PROVIDER,
    DAOYUAN_ASSET_ORIGIN: environment.DAOYUAN_ASSET_ORIGIN,
    DAOYUAN_ENABLE_AGENT_FRIENDLY:
      environment.DAOYUAN_ENABLE_AGENT_FRIENDLY,
    NEXT_PUBLIC_SITE_URL: environment.NEXT_PUBLIC_SITE_URL,
    NEXT_PUBLIC_CANONICAL_ORIGIN:
      environment.NEXT_PUBLIC_CANONICAL_ORIGIN,
    NEXT_PUBLIC_LEGACY_ORIGINS: environment.NEXT_PUBLIC_LEGACY_ORIGINS,
    APPLAUSE_ALLOWED_ORIGINS: environment.APPLAUSE_ALLOWED_ORIGINS,
    CLOUDFLARE_WEB_ANALYTICS_TOKEN:
      environment.CLOUDFLARE_WEB_ANALYTICS_TOKEN,
  });
  if (
    !parsed.success
    || parsed.data.DAOYUAN_ENVIRONMENT !== target
    || parsed.data.NEXT_PUBLIC_SITE_URL
      !== parsed.data.NEXT_PUBLIC_CANONICAL_ORIGIN
  ) {
    throw new Error('Invalid Cloudflare Workers Builds input');
  }
  return parsed.data;
}

function commandEnvVars(input: DeploymentInput): Record<string, string> {
  return Object.fromEntries(
    Object.entries(input).filter((entry): entry is [string, string] => (
      entry[0] !== 'CLOUDFLARE_ACCOUNT_ID' && typeof entry[1] === 'string'
    )),
  );
}

function runtimeVars(input: DeploymentInput): Record<string, string> {
  return Object.fromEntries(
    Object.entries(commandEnvVars(input)).filter(([name]) => (
      !secretVariableNames.has(name)
    )),
  );
}

export function runtimeSecrets(input: DeploymentInput): Record<string, string> {
  const secrets: Record<string, string> = {};
  for (const name of SECRET_VARIABLES) {
    const value = input[name];
    if (value !== undefined) secrets[name] = value;
  }
  return secrets;
}

function cloudflareCommandEnv(input: DeploymentInput): Record<string, string> {
  return {
    ...commandEnvVars(input),
    CLOUDFLARE_ENV: input.DAOYUAN_ENVIRONMENT === 'preview' ? 'preview' : '',
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
    CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
    DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
    WRANGLER_LOG_PATH: join(tmpdir(), 'daoyuan-wrangler-logs'),
  };
}

async function isolatedBuildEnv(input: DeploymentInput): Promise<Record<string, string>> {
  const env = cloudflareCommandEnv(input);
  for (const filename of [
    '.env.production.local',
    '.env.local',
    '.env.production',
    '.env',
  ]) {
    try {
      const fileValues = parseEnv(await readFile(resolve(projectRoot, filename), 'utf8'));
      for (const name of Object.keys(fileValues)) {
        if (!(name in env)) env[name] = '';
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return env;
}

async function isolatedWorkersBuildEnv(
  input: WorkersBuildInput,
): Promise<Record<string, string>> {
  const environment: Record<string, string> = {
    ...Object.fromEntries(Object.entries(process.env).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    )),
    ...input,
    CLOUDFLARE_ENV: input.DAOYUAN_ENVIRONMENT === 'preview' ? 'preview' : '',
    CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
    WRANGLER_LOG_PATH: join(tmpdir(), 'daoyuan-wrangler-logs'),
  };
  for (const name of [
    ...SECRET_VARIABLES,
    'DAOYUAN_AUTH_ORIGIN',
    'DAOYUAN_DISCORD_CLIENT_ID',
    'KV_REST_API_URL',
  ]) {
    environment[name] = '';
  }
  for (const filename of [
    '.env.production.local',
    '.env.local',
    '.env.production',
    '.env',
  ]) {
    try {
      const fileValues = parseEnv(await readFile(resolve(projectRoot, filename), 'utf8'));
      for (const name of Object.keys(fileValues)) {
        if (!(name in input)) environment[name] = '';
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return environment;
}

function containsSecretVariable(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsSecretVariable);
  return value !== null && typeof value === 'object' && Object.entries(value).some(
    ([key, child]) => secretVariableNames.has(key) || containsSecretVariable(child),
  );
}

export function materializeWranglerConfig(
  target: DeploymentTarget,
  built: WranglerConfig,
  input: DeploymentInput,
  builtDirectory = resolve(projectRoot, 'dist/server'),
): WranglerConfig {
  const expectedName = target === 'preview'
    ? 'daoyuan-wiki-preview'
    : 'daoyuan-wiki';
  if (built.name !== expectedName) {
    throw new Error(`Built Worker config does not target ${target}.`);
  }
  if (typeof built.main !== 'string' || typeof built.assets?.directory !== 'string') {
    throw new Error('Built Worker config has invalid artifact paths.');
  }
  if (customDomainOrigin(built) !== input.NEXT_PUBLIC_SITE_URL) {
    throw new Error('Built Worker route does not match deployment input.');
  }
  const materialized: WranglerConfig = {
    ...built,
    account_id: input.CLOUDFLARE_ACCOUNT_ID,
    main: resolve(builtDirectory, built.main),
    assets: {
      ...built.assets,
      directory: resolve(builtDirectory, built.assets.directory),
    },
    vars: runtimeVars(input),
  };
  if (containsSecretVariable(built) || containsSecretVariable(materialized.vars)) {
    throw new Error('Refusing to materialize secrets into plaintext Worker vars.');
  }
  return materialized;
}

async function readDeploymentInput(target: DeploymentTarget): Promise<DeploymentInput> {
  const inputPath = resolve(projectRoot, `.env.cloudflare.${target}`);
  const configPath = resolve(projectRoot, 'wrangler.jsonc');
  await access(inputPath, constants.R_OK).catch(() => {
    throw new Error(`Missing untracked deployment input: ${inputPath}`);
  });
  const configErrors: Array<{ error: number; offset: number; length: number }> = [];
  const config = parseJsonc(
    await readFile(configPath, 'utf8'),
    configErrors,
    { allowTrailingComma: true },
  ) as WranglerConfig;
  if (configErrors.length > 0 || !config || typeof config !== 'object') {
    throw new Error('Wrangler config is invalid.');
  }
  const input = parseEnv(await readFile(inputPath, 'utf8'));
  return parseDeploymentInput(
    target,
    input,
    deploymentOriginFromWranglerConfig(target, config),
  );
}

async function createTemporaryConfig(
  target: DeploymentTarget,
  input: DeploymentInput,
): Promise<{ directory: string }> {
  const builtDirectory = resolve(projectRoot, 'dist/server');
  const builtPath = resolve(builtDirectory, 'wrangler.json');
  const errors: Array<{ error: number; offset: number; length: number }> = [];
  const built = parseJsonc(
    await readFile(builtPath, 'utf8'),
    errors,
    { allowTrailingComma: true },
  ) as WranglerConfig;
  if (errors.length > 0 || !built || typeof built !== 'object') {
    throw new Error('Built Wrangler config is invalid.');
  }

  const directory = await mkdtemp(join(tmpdir(), 'daoyuan-wrangler-'));
  await writeFile(
    join(directory, 'wrangler.json'),
    `${JSON.stringify(
      materializeWranglerConfig(target, built, input, builtDirectory),
      null,
      2,
    )}\n`,
    { encoding: 'utf8', mode: 0o600 },
  );
  return { directory };
}

async function runCommand(
  command: string,
  args: readonly string[],
  env: Readonly<Record<string, string>>,
): Promise<void> {
  await new Promise<void>((resolvePromise, reject) => {
    const child = spawn(command, args, {
      cwd: projectRoot,
      env: { ...process.env, ...env },
      stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolvePromise();
      else reject(new Error(
        signal
          ? `Command terminated by ${signal}`
          : `Command failed with exit code ${code ?? 'unknown'}`,
      ));
    });
  });
}

async function build(input: DeploymentInput): Promise<void> {
  const env = await isolatedBuildEnv(input);
  await runCommand(
    resolve(monorepoRoot, 'node_modules/.bin/tsx'),
    [resolve(monorepoRoot, 'packages/catalog-data/src/public/sync-wiki-public.ts')],
    env,
  );
  await runCommand(
    resolve(projectRoot, 'node_modules/.bin/vinext'),
    ['build'],
    env,
  );
}

async function readWranglerConfig(path: string): Promise<WranglerConfig> {
  const errors: Array<{ error: number; offset: number; length: number }> = [];
  const decoded = parseJsonc(
    await readFile(path, 'utf8'),
    errors,
    { allowTrailingComma: true },
  ) as WranglerConfig;
  if (errors.length > 0 || !decoded || typeof decoded !== 'object') {
    throw new Error('Wrangler config is invalid.');
  }
  return decoded;
}

async function assertWorkersBuildArtifact(
  target: DeploymentTarget,
): Promise<void> {
  const source = await readWranglerConfig(resolve(projectRoot, 'wrangler.jsonc'));
  const builtDirectory = resolve(projectRoot, 'dist/server');
  const built = await readWranglerConfig(resolve(builtDirectory, 'wrangler.json'));
  const expectedName = target === 'preview'
    ? 'daoyuan-wiki-preview'
    : 'daoyuan-wiki';
  const expectedSecrets = requiredSecretVariables(target);
  const declaredSecrets = z.strictObject({
    required: z.array(z.string()),
  }).safeParse(built.secrets);
  if (
    built.name !== expectedName
    || built.keep_vars !== true
    || deploymentOriginFromWranglerConfig(target, source)
      !== customDomainOrigin(built)
    || !declaredSecrets.success
    || declaredSecrets.data.required.length !== expectedSecrets.length
    || expectedSecrets.some(
      (name) => !declaredSecrets.data.required.includes(name),
    )
    || typeof built.main !== 'string'
    || typeof built.assets?.directory !== 'string'
    || containsSecretVariable(built.vars)
  ) {
    throw new Error('Cloudflare Workers Builds artifact is invalid.');
  }
  await Promise.all([
    access(resolve(builtDirectory, built.main), constants.R_OK),
    access(resolve(builtDirectory, built.assets.directory), constants.R_OK),
  ]).catch(() => {
    throw new Error('Cloudflare Workers Builds artifact files are unavailable.');
  });
}

async function buildForWorkersBuilds(
  target: DeploymentTarget,
  input: WorkersBuildInput,
): Promise<void> {
  const environment = await isolatedWorkersBuildEnv(input);
  await runCommand(
    resolve(monorepoRoot, 'node_modules/.bin/tsx'),
    [resolve(monorepoRoot, 'packages/catalog-data/src/public/sync-wiki-public.ts')],
    environment,
  );
  await runCommand(
    resolve(projectRoot, 'node_modules/.bin/vinext'),
    ['build'],
    environment,
  );
  await assertWorkersBuildArtifact(target);
}

export function workersBuildsDeployArguments(): string[] {
  return [
    'deploy',
    '--config',
    resolve(projectRoot, 'dist/server/wrangler.json'),
    '--cwd',
    projectRoot,
    '--strict',
    '--keep-vars',
  ];
}

async function deployFromWorkersBuilds(
  target: DeploymentTarget,
  input: WorkersBuildInput,
): Promise<void> {
  await assertWorkersBuildArtifact(target);
  await runCommand(
    resolve(projectRoot, 'node_modules/.bin/wrangler'),
    workersBuildsDeployArguments(),
    {
      CLOUDFLARE_ACCOUNT_ID: input.CLOUDFLARE_ACCOUNT_ID,
      CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
      CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
      WRANGLER_LOG_PATH: join(tmpdir(), 'daoyuan-wrangler-logs'),
    },
  );
}

export function wranglerArguments(
  action: 'upload' | 'check' | 'deploy' | 'rollback',
  directory: string,
  versionId?: string,
): string[] {
  const configPath = join(directory, 'wrangler.json');
  return action === 'upload' || action === 'check'
    ? [
        'versions',
        'upload',
        ...(action === 'check' ? ['--dry-run'] : []),
        '--config',
        configPath,
        '--cwd',
        projectRoot,
        '--strict',
        '--preview-alias',
        'candidate',
        '--secrets-file',
        join(directory, 'secrets.json'),
      ]
    : action === 'deploy' && !versionId
      // Initial deployment of a Worker that does not exist yet: `versions deploy`
      // requires an already uploaded version, so fall back to a plain deploy.
      ? [
        'deploy',
        '--config',
        configPath,
        '--cwd',
        projectRoot,
        '--secrets-file',
        join(directory, 'secrets.json'),
      ]
      : action === 'deploy'
        ? [
          'versions',
          'deploy',
          `${versionId}@100%`,
          '--config',
          configPath,
          '--cwd',
          projectRoot,
          '--yes',
        ]
        : [
          'rollback',
          versionId ?? '',
          '--config',
          configPath,
          '--cwd',
          projectRoot,
          '--yes',
        ];
}

async function wrangler(
  target: DeploymentTarget,
  action: 'upload' | 'check' | 'deploy' | 'rollback',
  input: DeploymentInput,
  versionId?: string,
): Promise<void> {
  let exactVersionId: string | undefined;
  if (action === 'rollback' || (action === 'deploy' && versionId !== undefined)) {
    const parsedVersionId = z.uuid().safeParse(versionId);
    if (!parsedVersionId.success) {
      throw new Error(`${action} requires one Worker version UUID.`);
    }
    exactVersionId = parsedVersionId.data;
  }

  const temporary = await createTemporaryConfig(target, input);
  try {
    if (action === 'upload' || action === 'check' || (action === 'deploy' && !exactVersionId)) {
      await writeFile(
        join(temporary.directory, 'secrets.json'),
        `${JSON.stringify(runtimeSecrets(input))}\n`,
        { encoding: 'utf8', mode: 0o600 },
      );
    }
    await runCommand(
      resolve(projectRoot, 'node_modules/.bin/wrangler'),
      wranglerArguments(action, temporary.directory, exactVersionId),
      // The materialized config is already flattened for the target; selecting
      // the environment again would make Wrangler append the name suffix.
      { ...cloudflareCommandEnv(input), CLOUDFLARE_ENV: '' },
    );
  } finally {
    await rm(temporary.directory, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const target = deploymentTargetSchema.parse(process.argv[2]);
  const action = actionSchema.parse(process.argv[3]);
  if (action === 'builds-build' || action === 'builds-deploy') {
    const input = parseWorkersBuildInput(target, process.env);
    if (action === 'builds-build') await buildForWorkersBuilds(target, input);
    else await deployFromWorkersBuilds(target, input);
    return;
  }
  const input = await readDeploymentInput(target);

  if (action === 'build') await build(input);
  else await wrangler(target, action, input, process.argv[4]);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Cloudflare command failed.');
    process.exitCode = 1;
  });
}
