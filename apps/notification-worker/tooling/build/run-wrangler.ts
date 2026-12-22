import { constants } from 'node:fs';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseAuthSessionRuntimeConfigSchema } from '@daoyuan/auth/session/config';
import { runCommand } from '@daoyuan/cli/command';
import {
  cloudflareAccountIdSchema,
  InvalidDeploymentInputError,
  invalidInputVariables,
  previewOrigin,
  targetEnvironmentFile,
  targetSchema,
  type Target,
} from '@daoyuan/cli/target';
import { formatCliFailure } from '@daoyuan/cli/failure';
import { parse as parseDotenv } from 'dotenv';
import { WRANGLER_LOG_DIRECTORY } from '@daoyuan/workers-builds/environment';
import { readWranglerSource, setPreviewRouteHost, wranglerTargetEnvironment, wranglerWorkerName } from '@daoyuan/workers-builds/wrangler-source';
import { z } from 'zod';

const projectRoot = resolve(import.meta.dirname, '../..');

const actionSchema = z.enum(['check', 'deploy']);

const deploymentInputSchema = z.strictObject({
  CLOUDFLARE_ACCOUNT_ID: cloudflareAccountIdSchema,
  DAOYUAN_ENVIRONMENT: targetSchema,
  DAOYUAN_AUTH_SESSION_SECRET: z.string(),
});

type DeploymentAction = z.infer<typeof actionSchema>;
type DeploymentInput = z.infer<typeof deploymentInputSchema>;
type WranglerEnvironment = Record<string, unknown> & {
  vars?: Record<string, string>;
  routes?: { pattern: string }[];
};
type WranglerConfig = WranglerEnvironment & {
  main: string;
  alias?: Record<string, string>;
  env?: Record<string, WranglerEnvironment>;
};

/** Issues name only the variable: a Zod message could otherwise quote the value. */
export function parseDeploymentInput(target: Target, value: unknown): DeploymentInput {
  const parsed = deploymentInputSchema.safeParse(value);
  if (!parsed.success) throw new InvalidDeploymentInputError('Cloudflare', invalidInputVariables(parsed.error));
  // The Worker reads its session configuration by this rule, so a deployment cannot pass a secret it rejects.
  const { invalidVariables } = parseAuthSessionRuntimeConfigSchema(parsed.data);
  if (invalidVariables.length > 0) throw new InvalidDeploymentInputError('Cloudflare', invalidVariables);
  if (parsed.data.DAOYUAN_ENVIRONMENT !== target) throw new InvalidDeploymentInputError('Cloudflare', ['DAOYUAN_ENVIRONMENT']);
  return parsed.data;
}

function withSessionSecret<T extends WranglerEnvironment>(environment: T, input: DeploymentInput): T {
  return { ...environment, vars: { ...environment.vars, DAOYUAN_AUTH_SESSION_SECRET: input.DAOYUAN_AUTH_SESSION_SECRET } };
}

/** Use the same Preview route and cookie origin for hosted and operator deployments. */
export function notificationWranglerConfig(target: Target, root: string) {
  const source = readWranglerSource(root);
  if (typeof source.main !== 'string') throw new Error('Wrangler config does not define a Worker entry.');
  const config = { ...source, main: source.main } as WranglerConfig;
  if (target === 'preview') {
    const preview = config.env?.preview;
    if (!preview) throw new Error('Missing Preview Worker configuration.');
    const origin = previewOrigin();
    setPreviewRouteHost(preview.routes, origin);
    preview.vars = { ...preview.vars, DAOYUAN_AUTH_ORIGIN: origin };
  }
  return config;
}

/** The value becomes a plaintext Worker var, as in Wiki and Workshop, without entering git. */
export function materializeWranglerConfig(
  target: Target,
  config: WranglerConfig,
  input: DeploymentInput,
  root = projectRoot,
): WranglerConfig {
  const { $schema: _schema, ...source } = config;
  const located: WranglerConfig = {
    ...source,
    account_id: input.CLOUDFLARE_ACCOUNT_ID,
    main: resolve(root, config.main),
    alias: Object.fromEntries(Object.entries(config.alias ?? {}).map(([name, path]) => [name, resolve(root, path)])),
  };
  const environment = wranglerTargetEnvironment(config, target);
  if (!environment) return withSessionSecret(located, input);
  const selected = config.env?.[environment];
  if (!selected) throw new Error(`Wrangler config does not define ${environment}.`);
  return { ...located, env: { ...config.env, [environment]: withSessionSecret(selected, input) } };
}

export function wranglerArguments(
  environment: string,
  action: DeploymentAction,
  directory: string,
  root: string,
): string[] {
  return [
    'deploy',
    ...(action === 'check' ? ['--dry-run', '--outdir', resolve(root, 'dist')] : []),
    '--config',
    join(directory, 'wrangler.json'),
    '--cwd',
    root,
    `--env=${environment}`,
  ];
}

/** Path of the untracked deployment input for one target. */
function notificationDeploymentInputPath(target: Target, root = projectRoot): string {
  return targetEnvironmentFile(root, 'cloudflare', target);
}

async function readDeploymentInput(target: Target, root: string): Promise<DeploymentInput> {
  const inputPath = notificationDeploymentInputPath(target, root);
  await access(inputPath, constants.R_OK).catch((error: unknown) => {
    throw new Error(`Missing untracked deployment input: ${inputPath}`, { cause: error });
  });
  return parseDeploymentInput(target, parseDotenv(await readFile(inputPath, 'utf8')));
}

export type NotificationWranglerOptions = Readonly<{
  environment: Readonly<NodeJS.ProcessEnv>;
  runCommand: typeof runCommand;
  /** Notification Worker workspace root; defaults to this module's workspace. */
  projectRoot?: string;
}>;

export type NotificationWranglerResult = Readonly<{
  target: Target;
  action: DeploymentAction;
  worker: string;
  /** Bundle directory a `check` writes. */
  outdir?: string;
}>;

/** Deploys, or with `check` dry-runs, the Worker with `.env.cloudflare.<target>` from the workspace. */
export async function runNotificationWrangler(
  target: Target,
  action: DeploymentAction,
  options: NotificationWranglerOptions,
): Promise<NotificationWranglerResult> {
  const root = options.projectRoot ?? projectRoot;
  const input = await readDeploymentInput(target, root);
  const source = notificationWranglerConfig(target, root);
  const config = materializeWranglerConfig(target, source, input, root);
  const environment = wranglerTargetEnvironment(source, target);
  const worker = wranglerWorkerName(source, environment);

  const directory = await mkdtemp(join(tmpdir(), 'daoyuan-wrangler-'));
  try {
    await writeFile(join(directory, 'wrangler.json'), `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await options.runCommand(resolve(root, 'node_modules/.bin/wrangler'), wranglerArguments(environment, action, directory, root), {
      cwd: root,
      // Wrangler prints plaintext vars in its binding table at the default log level.
      environment: { ...options.environment, WRANGLER_LOG: 'error', WRANGLER_LOG_PATH: WRANGLER_LOG_DIRECTORY },
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  const result = { target, action, worker };
  return action === 'check' ? { ...result, outdir: resolve(root, 'dist') } : result;
}

async function main(): Promise<void> {
  const target = targetSchema.parse(process.argv[2]);
  // `check` runs through `daoyuan deploy check --worker notifications`.
  const action = actionSchema.extract(['deploy']).parse(process.argv[3]);
  await runNotificationWrangler(target, action, { environment: process.env, runCommand });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error) => {
    console.error(formatCliFailure(error, 'Cloudflare command failed.'));
    process.exitCode = 1;
  });
}
