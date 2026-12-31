import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { runCommand } from '@daoyuan/cli/command';
import { formatCliFailure } from '@daoyuan/cli/failure';
import {
  cloudflareAccountIdSchema,
  InvalidDeploymentInputError,
  invalidInputVariables,
  previewOrigin,
  targetEnvironmentFile,
  targetSchema,
  type Target,
} from '@daoyuan/cli/target';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { parse as parseDotenv } from 'dotenv';
import * as Effect from 'effect/Effect';
import * as z from 'zod';

import { withoutApplicationVariables, WRANGLER_LOG_DIRECTORY, wranglerPublishEnvironment } from '@daoyuan/workers-builds/environment';
import { assertWorkersBuildNodeRuntime } from '@daoyuan/workers-builds/node-runtime';
import { readWranglerSource, setPreviewRouteHost, wranglerTargetEnvironment, wranglerWorkerName } from '@daoyuan/workers-builds/wrangler-source';

/**
 * A Worker that owns one path route of the site's hostname. Wrangler bundles
 * its entry, `wrangler.jsonc` is its whole configuration, and the variables
 * of `.env.cloudflare.<target>` become plaintext Worker variables, as in Wiki
 * and Workshop, without entering git.
 */
export type RouteWorker = Readonly<{
  projectRoot: string;
  packageName: string;
  /** Names the Worker in operator messages. */
  label: string;
  /** The application variables its deployment input holds. */
  variables: Readonly<Record<string, z.ZodType<string>>>;
  /** Names the variables of the whole input that the running Worker would reject. */
  invalidVariables?: (input: Readonly<Record<string, string>>) => readonly string[];
  /** Preview variables that follow the private Preview origin. */
  previewVariables?: (origin: string) => Readonly<Record<string, string>>;
}>;

type DeploymentAction = 'check' | 'deploy';
const buildActionSchema = z.enum(['prepare', 'deploy', 'upload']);
type BuildAction = z.infer<typeof buildActionSchema>;
type RouteWorkerInput = Readonly<{ accountId: string; variables: Readonly<Record<string, string>> }>;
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
export function parseRouteWorkerInput(worker: RouteWorker, target: Target, value: unknown): RouteWorkerInput {
  const parsed = z.strictObject({
    CLOUDFLARE_ACCOUNT_ID: cloudflareAccountIdSchema,
    DAOYUAN_ENVIRONMENT: targetSchema,
    ...worker.variables,
  }).safeParse(value);
  if (!parsed.success) throw new InvalidDeploymentInputError('Cloudflare', invalidInputVariables(parsed.error));
  const { CLOUDFLARE_ACCOUNT_ID: accountId, DAOYUAN_ENVIRONMENT: environment, ...variables } = parsed.data;
  // The Worker reads its variables by this rule, so a deployment cannot pass a value it rejects.
  const invalid = worker.invalidVariables?.(parsed.data as Record<string, string>) ?? [];
  if (invalid.length > 0) throw new InvalidDeploymentInputError('Cloudflare', invalid);
  if (environment !== target) throw new InvalidDeploymentInputError('Cloudflare', ['DAOYUAN_ENVIRONMENT']);
  return { accountId, variables: variables as Record<string, string> };
}

/** The Worker's configuration with the private Preview origin, the same for hosted and operator deployments. */
export function routeWorkerConfig(worker: RouteWorker, target: Target, root = worker.projectRoot): WranglerConfig {
  const source = readWranglerSource(root);
  if (typeof source.main !== 'string') throw new Error('Wrangler config does not define a Worker entry.');
  const config = { ...source, main: source.main } as WranglerConfig;
  if (target === 'preview') {
    const preview = config.env?.preview;
    if (!preview) throw new Error('Missing Preview Worker configuration.');
    const origin = previewOrigin();
    setPreviewRouteHost(preview.routes, origin);
    preview.vars = { ...preview.vars, ...worker.previewVariables?.(origin) };
  }
  return config;
}

/** `config` with the deployment input, readable from outside the workspace. */
export function materializeRouteWorkerConfig(
  target: Target,
  config: WranglerConfig,
  input: RouteWorkerInput,
  root: string,
): WranglerConfig {
  const withVariables = <T extends WranglerEnvironment>(environment: T): T => (
    { ...environment, vars: { ...environment.vars, ...input.variables } }
  );
  const { $schema: _schema, ...source } = config;
  const located: WranglerConfig = {
    ...source,
    account_id: input.accountId,
    main: resolve(root, config.main),
    alias: Object.fromEntries(Object.entries(config.alias ?? {}).map(([name, path]) => [name, resolve(root, path)])),
  };
  const environment = wranglerTargetEnvironment(config, target);
  if (!environment) return withVariables(located);
  const selected = config.env?.[environment];
  if (!selected) throw new Error(`Wrangler config does not define ${environment}.`);
  return { ...located, env: { ...config.env, [environment]: withVariables(selected) } };
}

/** Removes a temporary file or directory once the command that read it has ended. */
const removed = (path: string) => portStep(() => rm(path, { recursive: true, force: true }));
const wranglerBinary = (root: string) => resolve(root, 'node_modules/.bin/wrangler');

export type RouteWorkerDeployOptions = Readonly<{
  environment: Readonly<NodeJS.ProcessEnv>;
  /** The Worker's workspace; its own by default. */
  projectRoot?: string;
}>;

export type RouteWorkerDeployResult = Readonly<{
  target: Target;
  action: DeploymentAction;
  worker: string;
  /** Bundle directory a `check` writes. */
  outdir?: string;
}>;

/** Deploys, or with `check` dry-runs, the Worker with `.env.cloudflare.<target>` from its workspace. */
export const deployRouteWorker: (
  worker: RouteWorker,
  target: Target,
  action: DeploymentAction,
  options: RouteWorkerDeployOptions,
) => Promise<RouteWorkerDeployResult> = promiseFunction(Effect.fn('workers-builds.route-worker.deploy')(function* (
  worker: RouteWorker,
  target: Target,
  action: DeploymentAction,
  options: RouteWorkerDeployOptions,
) {
  const root = options.projectRoot ?? worker.projectRoot;
  const inputPath = targetEnvironmentFile(root, 'cloudflare', target);
  yield* portStep(() => access(inputPath, constants.R_OK)).pipe(
    Effect.mapError((cause) => new Error(`Missing untracked deployment input: ${inputPath}`, { cause })),
  );
  const input = parseRouteWorkerInput(worker, target, parseDotenv(yield* portStep(() => readFile(inputPath, 'utf8'))));
  const source = routeWorkerConfig(worker, target, root);
  const config = materializeRouteWorkerConfig(target, source, input, root);
  const environment = wranglerTargetEnvironment(source, target);
  const outdir = resolve(root, 'dist');

  const directory = yield* portStep(() => mkdtemp(join(tmpdir(), 'daoyuan-wrangler-')));
  const configPath = join(directory, 'wrangler.json');
  yield* portStep(() => writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })).pipe(
    Effect.andThen(portStep(() => runCommand(wranglerBinary(root), [
      'deploy',
      ...(action === 'check' ? ['--dry-run', '--outdir', outdir] : []),
      '--config', configPath,
      '--cwd', root,
      `--env=${environment}`,
    ], {
      cwd: root,
      // Wrangler prints plaintext vars in its binding table at the default log level.
      environment: { ...options.environment, WRANGLER_LOG: 'error', WRANGLER_LOG_PATH: WRANGLER_LOG_DIRECTORY },
    }))),
    Effect.ensuring(Effect.orDie(removed(directory))),
  );
  return {
    target,
    action,
    worker: wranglerWorkerName(source, environment),
    ...(action === 'check' ? { outdir } : {}),
  };
}));

/** `keep_vars` retains the deployed variables, so these commands need no deployment input. */
export function routeWorkerBuildArguments(worker: RouteWorker, target: Target, action: BuildAction): string[] {
  const environment = `--env=${wranglerTargetEnvironment(readWranglerSource(worker.projectRoot), target)}`;
  if (action === 'prepare') return ['deploy', '--dry-run', '--outdir', 'dist', environment];
  return action === 'deploy' ? ['deploy', environment] : ['versions', 'upload', environment];
}

const runBuildWrangler = Effect.fn('workers-builds.route-worker.run-wrangler')(function* (
  worker: RouteWorker,
  target: Target,
  action: BuildAction,
  environment: NodeJS.ProcessEnv,
) {
  const root = worker.projectRoot;
  const args = routeWorkerBuildArguments(worker, target, action);
  if (target === 'production') {
    return yield* portStep(() => runCommand(wranglerBinary(root), args, { cwd: root, environment }));
  }
  // Place the temporary file beside the source so Wrangler resolves relative entrypoints identically.
  const path = resolve(root, `.env.wrangler-${randomUUID()}.json`);
  const config = routeWorkerConfig(worker, target);
  yield* portStep(() => writeFile(path, JSON.stringify(config), { flag: 'wx', mode: 0o600 })).pipe(
    Effect.andThen(portStep(() => runCommand(wranglerBinary(root), [...args, '--config', path], {
      cwd: root, environment: { ...environment, WRANGLER_LOG: 'error' },
    }))),
    Effect.ensuring(Effect.orDie(removed(path))),
  );
});

export function parseRouteWorkerBuildTarget(
  worker: RouteWorker,
  environment: Readonly<Record<string, string | undefined>>,
): Target {
  const parsed = targetSchema.safeParse(environment.DAOYUAN_ENVIRONMENT);
  if (!parsed.success) throw new Error(`Invalid ${worker.label} Workers Builds input`);
  return parsed.data;
}

/** Checks and the dry-run bundle need no account access or application variables. */
export function routeWorkerCheckEnvironment(
  worker: RouteWorker,
  source: Readonly<NodeJS.ProcessEnv>,
): NodeJS.ProcessEnv {
  return withoutApplicationVariables(source, ['CLOUDFLARE_', 'DAOYUAN_', ...Object.keys(worker.variables)]);
}

const buildRouteWorker = Effect.fn('workers-builds.route-worker.build')(function* (worker: RouteWorker, requested: string | undefined) {
  const monorepoRoot = resolve(worker.projectRoot, '../..');
  const { action, target } = yield* Effect.try({
    try: () => {
      assertWorkersBuildNodeRuntime(monorepoRoot);
      return { action: buildActionSchema.parse(requested), target: parseRouteWorkerBuildTarget(worker, process.env) };
    },
    catch: (error) => error,
  });
  if (action !== 'prepare') return yield* runBuildWrangler(worker, target, action, wranglerPublishEnvironment(process.env));
  const environment = routeWorkerCheckEnvironment(worker, process.env);
  yield* portStep(() => runCommand(
    resolve(monorepoRoot, 'node_modules/.bin/turbo'),
    ['run', 'typecheck', 'lint', `--filter=${worker.packageName}...`],
    { cwd: monorepoRoot, environment },
  ));
  yield* runBuildWrangler(worker, target, 'prepare', environment);
});

/** Runs a command of the process, reporting its failure as the process's own. */
function runCli(command: Effect.Effect<unknown, unknown>, fallback: string): Promise<void> {
  return runPromise(command.pipe(
    Effect.asVoid,
    Effect.catch((error) => Effect.sync(() => {
      console.error(formatCliFailure(error, fallback));
      process.exitCode = 1;
    })),
  ));
}

/** `<target> deploy`; `check` runs through `daoyuan deploy check --worker <name>`. */
export function runRouteWorkerDeployCli(worker: RouteWorker, [target, action]: readonly string[]): Promise<void> {
  return runCli(Effect.try({
    try: () => ({ target: targetSchema.parse(target), action: z.literal('deploy').parse(action) }),
    catch: (error) => error,
  }).pipe(Effect.flatMap((command) => portStep(() => (
    deployRouteWorker(worker, command.target, command.action, { environment: process.env })
  )))), `${worker.label} deployment failed`);
}

/** `prepare`, `deploy` or `upload`, as its Workers Builds project runs them. */
export function runRouteWorkerBuildCli(worker: RouteWorker, [action]: readonly string[]): Promise<void> {
  return runCli(buildRouteWorker(worker, action), `${worker.label} Workers Build failed`);
}
