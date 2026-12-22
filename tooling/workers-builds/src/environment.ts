import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { parse as parseDotenv } from 'dotenv';
import * as Effect from 'effect/Effect';

import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

/**
 * Wrangler must read only the generated configuration and the variables a
 * command passes explicitly, never `.env`/`.dev.vars` or the whole process.
 */
export const WRANGLER_ISOLATION = Object.freeze({
  CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
  CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
});

/** Where commands that carry plaintext variables keep Wrangler's logs, outside the repository. */
export const WRANGLER_LOG_DIRECTORY = join(tmpdir(), 'daoyuan-wrangler-logs');

/**
 * Every variable the framework would load from a workspace's local env files
 * in a Production build. A deployment build sets the ones it does not select
 * to an empty string, so a developer's value never reaches the bundle.
 */
export const localEnvironmentVariableNames: (projectRoot: string) => Promise<ReadonlySet<string>> = promiseFunction(
  Effect.fn('workers-builds.local-environment-names')(function* (projectRoot: string) {
    const files = yield* Effect.forEach(
      ['.env.production.local', '.env.local', '.env.production', '.env'],
      (name) => portStep(() => readFile(resolve(projectRoot, name), 'utf8')).pipe(
        // A file the workspace does not have sets no variable.
        Effect.catchIf((error) => (error as NodeJS.ErrnoException | null)?.code === 'ENOENT', () => Effect.succeed('')),
      ),
      { concurrency: 'unbounded' },
    );
    return new Set(files.flatMap((text) => Object.keys(parseDotenv(text))));
  }),
);

/** `source` without any variable whose name starts with one of `prefixes`. */
export function withoutApplicationVariables(
  source: Readonly<NodeJS.ProcessEnv>,
  prefixes: readonly string[],
): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...source };
  for (const name of Object.keys(environment)) {
    if (prefixes.some((prefix) => name.startsWith(prefix))) delete environment[name];
  }
  return environment;
}

/**
 * The isolated compiler environment of a Workers Builds `prepare`: application
 * variables removed, then only `input` and the Wrangler environment restored.
 */
export function workersBuildEnvironment(
  source: Readonly<NodeJS.ProcessEnv>,
  prefixes: readonly string[],
  input: Readonly<Record<string, string | undefined>>,
): NodeJS.ProcessEnv {
  return Object.assign(withoutApplicationVariables(source, prefixes), input, WRANGLER_ISOLATION);
}

/** The environment Wrangler publishes a generated artifact with. */
export function wranglerPublishEnvironment(
  source: Readonly<NodeJS.ProcessEnv>,
  extra: Readonly<Record<string, string>> = {},
): NodeJS.ProcessEnv {
  return { ...source, CLOUDFLARE_ENV: '', ...WRANGLER_ISOLATION, WRANGLER_LOG: 'error', ...extra };
}
