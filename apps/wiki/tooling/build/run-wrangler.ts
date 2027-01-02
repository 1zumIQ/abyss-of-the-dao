import { constants } from 'node:fs';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runCommand } from '@daoyuan/cli/command';
import {
  cloudflareAccountIdSchema,
  httpsOriginSchema,
  InvalidDeploymentInputError,
  invalidInputVariables,
  previewOrigin,
  targetSchema,
  type Target,
} from '@daoyuan/cli/target';
import { formatCliFailure } from '@daoyuan/cli/failure';
import { productionReadinessSecretSchema } from '@daoyuan/monitoring/production-readiness-secret';
import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';
import {
  readGeneratedWranglerConfig,
  resolveWorkersBuildArtifactPath,
  type GeneratedWranglerConfig,
} from '@daoyuan/workers-builds/artifact';
import { localEnvironmentVariableNames, WRANGLER_ISOLATION, WRANGLER_LOG_DIRECTORY } from '@daoyuan/workers-builds/environment';
import { readWranglerSource, wranglerTargetEnvironment, wranglerWorkerName } from '@daoyuan/workers-builds/wrangler-source';
import { parse as parseDotenv } from 'dotenv';
import * as z from 'zod';

import { wikiBuildVariables } from './build-variables';
import { runWikiBuild } from './platform/run-build';
import { validateRuntimeEnvironment } from '../runtime/validate-runtime-env';

const projectRoot = resolve(import.meta.dirname, '../..');

const actionSchema = z.enum(['build', 'upload', 'check', 'deploy']);
// `check` runs through `daoyuan deploy check --worker wiki`.
const packageScriptActionSchema = actionSchema.extract(['build', 'upload', 'deploy']);
const nonEmptyStringSchema = z.string().min(1).refine((value) => value.trim() === value);
const customDomainRoutesSchema = z.tuple([
  z.strictObject({
    pattern: z.string(),
    custom_domain: z.literal(true),
  }),
]);
const deploymentInputSchema = z.strictObject({
  ...wikiBuildVariables,
  CLOUDFLARE_ACCOUNT_ID: cloudflareAccountIdSchema,
  DAOYUAN_AUTH_ORIGIN: httpsOriginSchema,
  DAOYUAN_DISCORD_CLIENT_ID: nonEmptyStringSchema,
  DAOYUAN_DISCORD_CLIENT_SECRET: nonEmptyStringSchema,
  DAOYUAN_AUTH_SESSION_SECRET: nonEmptyStringSchema,
  CONSUMER_SUBJECT_HMAC_SECRET: nonEmptyStringSchema,
  DAOYUAN_PRODUCTION_READINESS_SECRET: productionReadinessSecretSchema.optional(),
  APPLAUSE_CRON_TOKEN: nonEmptyStringSchema.optional(),
  KV_REST_API_URL: httpsOriginSchema,
  KV_REST_API_TOKEN: nonEmptyStringSchema,
  CLOUDFLARE_WEB_ANALYTICS_TOKEN: nonEmptyStringSchema,
  DAOYUAN_WIKI_SENTRY_ENABLED: z.enum(['true', 'false']).optional(),
  SENTRY_DSN: z.string().optional(),
  NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED: z.enum(['true', 'false']).optional(),
  NEXT_PUBLIC_SENTRY_DSN: z.string().optional(),
});

export type WikiWranglerAction = z.infer<typeof actionSchema>;
type DeploymentInput = z.infer<typeof deploymentInputSchema>;
type WranglerConfig = Record<string, unknown> & {
  vars?: Record<string, string>;
  env?: Record<string, Record<string, unknown>>;
  routes?: unknown;
};

function customDomainOrigin(source: unknown): string {
  const routes = customDomainRoutesSchema.safeParse(source);
  if (!routes.success) {
    throw new Error('Expected exactly one Wrangler custom domain route.');
  }
  const [route] = routes.data;
  const parsed = httpsOriginSchema.safeParse(`https://${route.pattern}`);
  if (!parsed.success) {
    throw new Error('Wrangler custom domain route is invalid.');
  }
  return parsed.data;
}

export function deploymentOriginFromWranglerConfig(
  target: Target,
  config: WranglerConfig,
): string {
  const environment = wranglerTargetEnvironment(config, target);
  const targetConfig = environment ? config.env?.[environment] : config;
  if (!targetConfig) {
    throw new Error(`Wrangler config does not define ${target}.`);
  }
  return customDomainOrigin(targetConfig.routes);
}

/**
 * Variables the Wiki no longer reads, with what replaced them. An input that
 * still sets one is rejected by name, so a stale untracked input file fails
 * with the fix instead of a bare unrecognized key.
 */
const RETIRED_VARIABLES: Readonly<Record<string, string>> = Object.freeze({
  DAOYUAN_FONT_ORIGIN: 'only the OG Worker draws share images, and its Wrangler config names the origin',
  DAOYUAN_WIKI_DATASET_SOURCE: 'the Wiki reads only the published Wiki Datasets',
});

export function parseDeploymentInput(
  target: Target,
  value: unknown,
  expectedOrigin: string,
): DeploymentInput {
  const retired = typeof value === 'object' && value !== null
    ? Object.keys(RETIRED_VARIABLES).filter((variable) => Object.hasOwn(value, variable))
    : [];
  if (retired.length > 0) {
    throw new Error(`Retired Cloudflare deployment input; remove it:\n${
      retired.map((variable) => `- ${variable}: ${RETIRED_VARIABLES[variable]}`).join('\n')
    }`);
  }
  const parsed = deploymentInputSchema.safeParse(value);
  if (!parsed.success) {
    throw new InvalidDeploymentInputError('Cloudflare', invalidInputVariables(parsed.error));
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
  if (
    input.DAOYUAN_WIKI_SENTRY_ENABLED === 'true'
    && readEnabledSentryDsn('true', input.SENTRY_DSN) === null
  ) invalidVariables.push('SENTRY_DSN');
  if (
    input.NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED === 'true'
    && readEnabledSentryDsn('true', input.NEXT_PUBLIC_SENTRY_DSN) === null
  ) invalidVariables.push('NEXT_PUBLIC_SENTRY_DSN');
  invalidVariables.push(
    ...validateRuntimeEnvironment({
      ...input,
      DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
    }).map(({ variable }) => variable),
  );
  if (invalidVariables.length > 0) {
    throw new InvalidDeploymentInputError('Cloudflare', invalidVariables);
  }
  return input;
}

function commandEnvVars(input: DeploymentInput): Record<string, string> {
  return Object.fromEntries(
    Object.entries(input).filter((entry): entry is [string, string] => (
      entry[0] !== 'CLOUDFLARE_ACCOUNT_ID' && typeof entry[1] === 'string'
    )),
  );
}

function cloudflareCommandEnv(input: DeploymentInput, environment: string): Record<string, string> {
  return {
    ...commandEnvVars(input),
    CLOUDFLARE_ENV: environment,
    ...WRANGLER_ISOLATION,
    DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
    WRANGLER_LOG: 'error',
    WRANGLER_LOG_PATH: WRANGLER_LOG_DIRECTORY,
  };
}

async function isolatedBuildEnv(input: DeploymentInput, root: string, environment: string): Promise<Record<string, string>> {
  const env = cloudflareCommandEnv(input, environment);
  for (const name of await localEnvironmentVariableNames(root)) {
    if (!(name in env)) env[name] = '';
  }
  return env;
}

/** The build writes this origin for the deployment input to keep; every other built variable is replaced. */
const builtVariablesSchema = z.looseObject({ DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: z.string().optional() });

export function materializeWranglerConfig(
  target: Target,
  built: GeneratedWranglerConfig,
  input: DeploymentInput,
  root = projectRoot,
  expectedName = wikiWorkerName(readWranglerSource(projectRoot), target),
): WranglerConfig {
  if (built.name !== expectedName) {
    throw new Error(`Built Worker config does not target ${target}.`);
  }
  if (customDomainOrigin(built.routes) !== input.NEXT_PUBLIC_SITE_URL) {
    throw new Error('Built Worker route does not match deployment input.');
  }
  const artifact = { projectRoot: root, label: 'Wiki' };
  const { DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: publicBlobOrigin } = builtVariablesSchema.parse(built.vars ?? {});
  return {
    ...built,
    account_id: input.CLOUDFLARE_ACCOUNT_ID,
    main: resolveWorkersBuildArtifactPath(artifact, built.main, 'server'),
    assets: {
      ...built.assets,
      directory: resolveWorkersBuildArtifactPath(artifact, built.assets.directory, 'dist'),
    },
    vars: {
      ...commandEnvVars(input),
      ...(publicBlobOrigin === undefined ? {} : { DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: publicBlobOrigin }),
    },
  };
}

async function readDeploymentInput(target: Target, root: string, config: WranglerConfig): Promise<DeploymentInput> {
  const inputPath = resolve(root, `.env.cloudflare.${target}`);
  await access(inputPath, constants.R_OK).catch((error: unknown) => {
    throw new Error(`Missing untracked deployment input: ${inputPath}`, { cause: error });
  });
  const input = parseDotenv(await readFile(inputPath, 'utf8'));
  return parseDeploymentInput(
    target,
    input,
    target === 'preview' ? previewOrigin() : deploymentOriginFromWranglerConfig(target, config),
  );
}

async function createTemporaryConfig(
  target: Target,
  input: DeploymentInput,
  root: string,
  workerName: string,
): Promise<{ directory: string }> {
  const built = await readGeneratedWranglerConfig({ projectRoot: root, label: 'Wiki' });
  const directory = await mkdtemp(join(tmpdir(), 'daoyuan-wrangler-'));
  await writeFile(
    join(directory, 'wrangler.json'),
    `${JSON.stringify(
      materializeWranglerConfig(target, built, input, root, workerName),
      null,
      2,
    )}\n`,
    { encoding: 'utf8', mode: 0o600 },
  );
  return { directory };
}

async function build(input: DeploymentInput, options: WikiWranglerOptions, environment: string): Promise<void> {
  const env = await isolatedBuildEnv(input, options.projectRoot ?? projectRoot, environment);
  await runWikiBuild({ ...(options.environment as NodeJS.ProcessEnv), ...env });
}

export function wranglerArguments(
  action: 'upload' | 'check' | 'deploy',
  directory: string,
  versionId?: string,
  root = projectRoot,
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
        root,
        '--strict',
        '--preview-alias',
        'candidate',
      ]
    : !versionId
      // Initial deployment of a Worker that does not exist yet: `versions deploy`
      // requires an already uploaded version, so fall back to a plain deploy.
      ? [
        'deploy',
        '--config',
        configPath,
        '--cwd',
        root,
      ]
      : [
        'versions',
        'deploy',
        `${versionId}@100%`,
        '--config',
        configPath,
        '--cwd',
        root,
        '--yes',
      ];
}

async function wrangler(
  target: Target,
  action: 'upload' | 'check' | 'deploy',
  input: DeploymentInput,
  options: WikiWranglerOptions,
  workerName: string,
): Promise<string | undefined> {
  const root = options.projectRoot ?? projectRoot;
  const { versionId } = options;
  let exactVersionId: string | undefined;
  if (action === 'deploy' && versionId !== undefined) {
    const parsedVersionId = z.uuid().safeParse(versionId);
    if (!parsedVersionId.success) {
      throw new Error(`${action} requires one Worker version UUID.`);
    }
    exactVersionId = parsedVersionId.data;
  }

  const temporary = await createTemporaryConfig(target, input, root, workerName);
  try {
    await options.runCommand(
      resolve(root, 'node_modules/.bin/wrangler'),
      wranglerArguments(action, temporary.directory, exactVersionId, root),
      {
        cwd: root,
        // The materialized config is already flattened for the target; selecting
        // the environment again would make Wrangler append the name suffix.
        environment: { ...(options.environment as NodeJS.ProcessEnv), ...cloudflareCommandEnv(input, '') },
      },
    );
  } finally {
    await rm(temporary.directory, { recursive: true, force: true });
  }
  return exactVersionId;
}

export type WikiWranglerOptions = Readonly<{
  /** Base environment for child commands, before the deployment input is applied. */
  environment: Readonly<Record<string, string | undefined>>;
  runCommand: typeof runCommand;
  /** Wiki workspace root; defaults to this module's workspace. */
  projectRoot?: string;
  /** Worker version UUID for a version-pinned `deploy`. */
  versionId?: string;
}>;

export type WikiWranglerResult = Readonly<{
  target: Target;
  action: WikiWranglerAction;
  worker: string;
  versionId?: string;
}>;

function wikiWorkerName(config: WranglerConfig, target: Target): string {
  return wranglerWorkerName(config, wranglerTargetEnvironment(config, target));
}

/**
 * Builds the Worker bundle, or runs one Wrangler action against the built
 * bundle, with `.env.cloudflare.<target>` read from the Wiki workspace.
 */
export async function runWikiWrangler(
  target: Target,
  action: WikiWranglerAction,
  options: WikiWranglerOptions,
): Promise<WikiWranglerResult> {
  const root = options.projectRoot ?? projectRoot;
  const config = readWranglerSource(root);
  const input = await readDeploymentInput(target, root, config);
  const result = { target, action, worker: wikiWorkerName(config, target) };
  if (action === 'build') {
    await build(input, options, wranglerTargetEnvironment(config, target));
    return result;
  }
  const versionId = await wrangler(target, action, input, options, result.worker);
  return versionId === undefined ? result : { ...result, versionId };
}

async function main(): Promise<void> {
  const target = targetSchema.parse(process.argv[2]);
  const action = packageScriptActionSchema.parse(process.argv[3]);
  await runWikiWrangler(target, action, {
    environment: process.env,
    runCommand,
    versionId: process.argv[4],
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error) => {
    console.error(formatCliFailure(error, 'Cloudflare command failed.'));
    process.exitCode = 1;
  });
}
