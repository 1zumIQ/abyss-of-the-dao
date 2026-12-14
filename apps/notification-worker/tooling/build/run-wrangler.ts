import { constants } from 'node:fs';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runCommand } from '@daoyuan/cli/command';
import { previewOrigin } from '@daoyuan/cli/target';
import { formatCliFailure } from '@daoyuan/cli/failure';
import { parse as parseDotenv } from 'dotenv';
import { readWranglerSource, setPreviewRouteHost, wranglerTargetEnvironment, wranglerWorkerName } from '@daoyuan/workers-builds/wrangler-source';
import { z } from 'zod';

const projectRoot = resolve(import.meta.dirname, '../..');

const deploymentTargetSchema = z.enum(['preview', 'production']);
const actionSchema = z.enum(['check', 'deploy']);
// Standard Base64 of exactly 32 bytes always has 43 characters and one padding mark.
const sessionSecretSchema = z.string().regex(/^[A-Za-z0-9+/]{43}=$/u);

const deploymentInputSchema = z.strictObject({
  CLOUDFLARE_ACCOUNT_ID: z.string().regex(/^[a-f0-9]{32}$/u),
  DAOYUAN_ENVIRONMENT: deploymentTargetSchema,
  DAOYUAN_AUTH_SESSION_SECRET: sessionSecretSchema,
});

type DeploymentTarget = z.infer<typeof deploymentTargetSchema>;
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
export function parseDeploymentInput(target: DeploymentTarget, value: unknown): DeploymentInput {
  const parsed = deploymentInputSchema.safeParse(value);
  const invalid = parsed.success
    ? parsed.data.DAOYUAN_ENVIRONMENT === target ? [] : ['DAOYUAN_ENVIRONMENT']
    : [...new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? 'input')))];
  if (!parsed.success || invalid.length > 0) {
    throw new Error(`Invalid Cloudflare deployment input:\n${invalid.map((name) => `- ${name}`).join('\n')}`);
  }
  return parsed.data;
}

function withSessionSecret<T extends WranglerEnvironment>(environment: T, input: DeploymentInput): T {
  return { ...environment, vars: { ...environment.vars, DAOYUAN_AUTH_SESSION_SECRET: input.DAOYUAN_AUTH_SESSION_SECRET } };
}

/** Use the same Preview route and cookie origin for hosted and operator deployments. */
export function notificationWranglerConfig(target: DeploymentTarget, root: string) {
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
  target: DeploymentTarget,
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
function notificationDeploymentInputPath(target: DeploymentTarget, root = projectRoot): string {
  return resolve(root, `.env.cloudflare.${target}`);
}

async function readDeploymentInput(target: DeploymentTarget, root: string): Promise<DeploymentInput> {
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
  target: DeploymentTarget;
  action: DeploymentAction;
  worker: string;
  /** Bundle directory a `check` writes. */
  outdir?: string;
}>;

/** Deploys, or with `check` dry-runs, the Worker with `.env.cloudflare.<target>` from the workspace. */
export async function runNotificationWrangler(
  target: DeploymentTarget,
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
      environment: { ...options.environment, WRANGLER_LOG: 'error', WRANGLER_LOG_PATH: join(tmpdir(), 'daoyuan-wrangler-logs') },
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  const result = { target, action, worker };
  return action === 'check' ? { ...result, outdir: resolve(root, 'dist') } : result;
}

async function main(): Promise<void> {
  const target = deploymentTargetSchema.parse(process.argv[2]);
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
