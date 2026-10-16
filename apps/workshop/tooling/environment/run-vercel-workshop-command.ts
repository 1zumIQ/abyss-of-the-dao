import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type WorkshopVercelEnvironment = 'preview' | 'production';

export type WorkshopVercelEnvironmentCommand = Readonly<{
  target: WorkshopVercelEnvironment;
  command: readonly [string, ...string[]];
}>;

type CommandResult = Readonly<{
  error?: Error;
  status: number | null;
}>;

type WorkshopVercelEnvironmentRunnerDependencies = Readonly<{
  createTemporaryDirectory(prefix: string): string;
  createDirectory(pathname: string): void;
  copyFile(source: string, destination: string): void;
  removeDirectory(pathname: string): void;
  run(
    executable: string,
    arguments_: readonly string[],
    options: Readonly<{
      cwd: string;
      env: NodeJS.ProcessEnv;
      stdio: 'inherit';
    }>,
  ): CommandResult;
}>;

const workshopRoot = fileURLToPath(new URL('../..', import.meta.url));
const runnerPath = fileURLToPath(import.meta.url);
const linkedProjectPath = join(workshopRoot, '.vercel', 'project.json');
const vercelCliParentEnvironmentNames = new Set([
  'ALL_PROXY',
  'COLORTERM',
  'COREPACK_HOME',
  'FORCE_COLOR',
  'HOME',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'LOGNAME',
  'NODE_EXTRA_CA_CERTS',
  'NODE_ENV',
  'NO_COLOR',
  'NO_PROXY',
  'PATH',
  'PNPM_HOME',
  'SHELL',
  'SSL_CERT_DIR',
  'SSL_CERT_FILE',
  'TERM',
  'TMPDIR',
  'USER',
  'XDG_CACHE_HOME',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'all_proxy',
  'http_proxy',
  'https_proxy',
  'no_proxy',
]);

const defaultDependencies: WorkshopVercelEnvironmentRunnerDependencies = {
  createTemporaryDirectory: (prefix) => mkdtempSync(prefix),
  createDirectory: (pathname) => mkdirSync(pathname),
  copyFile: (source, destination) => copyFileSync(source, destination),
  removeDirectory: (pathname) => {
    rmSync(pathname, { recursive: true, force: true });
  },
  run: (executable, arguments_, options) => (
    spawnSync(executable, [...arguments_], options)
  ),
};

function failArguments(): never {
  throw new TypeError(
    'Expected preview|production followed by one Workshop pnpm script',
  );
}

export function parseWorkshopVercelEnvironmentCommand(
  arguments_: readonly string[],
): WorkshopVercelEnvironmentCommand {
  const target = arguments_[0];
  const script = arguments_[1];
  if (
    (target !== 'preview' && target !== 'production')
    || typeof script !== 'string'
    || script.length === 0
    || script.startsWith('-')
  ) {
    return failArguments();
  }
  const command: [string, ...string[]] = [
    script,
    ...arguments_.slice(2),
  ];
  return Object.freeze({
    target,
    command: Object.freeze(command),
  });
}

export function createVercelEnvironmentRunArguments(
  command: WorkshopVercelEnvironmentCommand,
  isolatedRoot: string,
): readonly string[] {
  return Object.freeze([
    'env',
    'run',
    '--cwd',
    isolatedRoot,
    '--environment',
    command.target,
    '--',
    'pnpm',
    '--dir',
    workshopRoot,
    ...command.command,
  ]);
}

export function createIsolatedVercelCliEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(environment).filter(([name]) => (
      vercelCliParentEnvironmentNames.has(name)
    )),
  ) as NodeJS.ProcessEnv;
}

export function runWorkshopVercelEnvironmentCommand(
  command: WorkshopVercelEnvironmentCommand,
  dependencies: WorkshopVercelEnvironmentRunnerDependencies =
    defaultDependencies,
): number {
  const isolatedRoot = dependencies.createTemporaryDirectory(
    join(tmpdir(), 'daoyuan-workshop-vercel-env-'),
  );
  let operationError: unknown;
  let status: number | undefined;
  try {
    const isolatedLinkDirectory = join(isolatedRoot, '.vercel');
    dependencies.createDirectory(isolatedLinkDirectory);
    dependencies.copyFile(
      linkedProjectPath,
      join(isolatedLinkDirectory, 'project.json'),
    );
    const result = dependencies.run(
      'vercel',
      createVercelEnvironmentRunArguments(command, isolatedRoot),
      {
        cwd: workshopRoot,
        env: createIsolatedVercelCliEnvironment(process.env),
        stdio: 'inherit',
      },
    );
    if (result.error) throw result.error;
    status = result.status ?? 1;
  } catch (error) {
    operationError = error;
  }
  let cleanupError: unknown;
  try {
    dependencies.removeDirectory(isolatedRoot);
  } catch (error) {
    cleanupError = error;
  }
  if (operationError !== undefined && cleanupError !== undefined) {
    throw new AggregateError(
      [operationError, cleanupError],
      'WORKSHOP_VERCEL_ENVIRONMENT_COMMAND_AND_CLEANUP_FAILED',
    );
  }
  if (operationError !== undefined) {
    if (operationError instanceof Error) throw operationError;
    throw new Error('WORKSHOP_VERCEL_ENVIRONMENT_NON_ERROR_FAILURE', {
      cause: operationError,
    });
  }
  if (cleanupError !== undefined) {
    throw new Error('WORKSHOP_VERCEL_ENVIRONMENT_CLEANUP_FAILED', {
      cause: cleanupError,
    });
  }
  return status ?? 1;
}

function safeFailureCode(error: unknown): string {
  if (error instanceof Error) {
    if (/^[A-Z0-9_]{2,96}$/u.test(error.message)) return error.message;
    if (
      'code' in error
      && typeof error.code === 'string'
      && /^[A-Z0-9_]{2,87}$/iu.test(error.code)
    ) return `PROVIDER_${error.code.toUpperCase()}`;
    if (error instanceof TypeError) {
      return 'WORKSHOP_VERCEL_ENVIRONMENT_CONFIGURATION_INVALID';
    }
  }
  return 'WORKSHOP_VERCEL_ENVIRONMENT_COMMAND_FAILED';
}

function isMainModule(): boolean {
  return process.argv[1] !== undefined
    && resolve(process.argv[1]) === runnerPath;
}

if (isMainModule()) {
  try {
    const command = parseWorkshopVercelEnvironmentCommand(
      process.argv.slice(2),
    );
    process.exitCode = runWorkshopVercelEnvironmentCommand(command);
  } catch (error) {
    console.error(
      `Workshop Vercel environment command failed: ${safeFailureCode(error)}`,
    );
    process.exitCode = 1;
  }
}
