import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { parse as parseEnvFile } from 'dotenv';
import { resolveRuntimeEnvironment } from '@daoyuan/schema/runtime-environment';

const require = createRequire(import.meta.url);
const nextEnvironment = require('@next/env') as typeof import('@next/env');
const { loadEnvConfig, updateInitialEnv } = nextEnvironment;

let previouslyLoadedFileValues = new Map<string, string>();

export type RuntimeEnvLoadTarget = 'production-build' | 'provider-test';

export function shouldLoadDevelopmentEnvFiles(
  target: RuntimeEnvLoadTarget,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  if (target === 'production-build') return false;
  const environment = resolveRuntimeEnvironment(env).environment;
  return environment !== 'production' && environment !== 'preview';
}

export function loadProjectRuntimeEnv(
  target: RuntimeEnvLoadTarget,
  projectDir = process.cwd(),
): ReturnType<typeof loadEnvConfig> {
  const development = shouldLoadDevelopmentEnvFiles(target);
  const nodeEnv = development ? 'development' : 'production';
  const previousNodeEnv = process.env.NODE_ENV;
  const mutableEnvironment = process.env as Record<string, string | undefined>;

  // @next/env gives NODE_ENV=test precedence over its explicit dev flag. These
  // commands are production/development runtime gates, so select the same mode
  // Next would use for the corresponding command even when a parent test shell
  // leaks NODE_ENV=test. Synchronizing @next/env's exported initial snapshot
  // preserves credentials injected after an earlier programmatic load while
  // excluding values that came only from the previous env file set.
  mutableEnvironment.NODE_ENV = nodeEnv;
  synchronizeNextInitialEnvironment(nodeEnv);
  try {
    const result = loadEnvConfig(projectDir, development, console, true);
    previouslyLoadedFileValues = new Map(
      Object.entries(result.parsedEnv ?? {})
        .filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    );
    return result;
  } finally {
    if (previousNodeEnv === undefined) delete mutableEnvironment.NODE_ENV;
    else mutableEnvironment.NODE_ENV = previousNodeEnv;
    updateInitialEnv({ NODE_ENV: previousNodeEnv });
  }
}

function synchronizeNextInitialEnvironment(nodeEnv: string): void {
  const currentEnvironment: Record<string, string | undefined> = {
    ...process.env,
    NODE_ENV: nodeEnv,
  };
  for (const [name, value] of previouslyLoadedFileValues) {
    if (currentEnvironment[name] === value) delete currentEnvironment[name];
  }

  const initialEnvironment = nextEnvironment.initialEnv;
  if (!initialEnvironment) return;
  for (const name of Object.keys(initialEnvironment)) {
    if (!(name in currentEnvironment)) delete initialEnvironment[name];
  }
  updateInitialEnv(currentEnvironment);
}

export type ProjectRuntimeEnvSnapshot = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  /** Project-relative env files that contributed, in precedence order. */
  loadedEnvFiles: readonly string[];
}>;

/**
 * The environment `loadProjectRuntimeEnv` would produce, computed without
 * touching `process.env` or @next/env's process-wide state. It follows Next's
 * file order and precedence: `base` wins, then the first file defining a name;
 * `$NAME`/`${NAME:-default}` expand against what is already resolved.
 */
export function readProjectRuntimeEnv(
  target: RuntimeEnvLoadTarget,
  projectDir: string,
  base: Readonly<Record<string, string | undefined>>,
): ProjectRuntimeEnvSnapshot {
  const mode = shouldLoadDevelopmentEnvFiles(target, base) ? 'development' : 'production';
  const environment: Record<string, string | undefined> = { ...base };
  const loadedEnvFiles: string[] = [];
  for (const file of [`.env.${mode}.local`, '.env.local', `.env.${mode}`, '.env']) {
    let contents: string;
    try {
      const path = join(projectDir, file);
      const stats = statSync(path);
      if (!stats.isFile() && !stats.isFIFO()) continue;
      contents = readFileSync(path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw new Error(`Runtime env file ${file} is unreadable`, { cause: error });
    }
    loadedEnvFiles.push(file);
    const parsed = parseEnvFile(contents);
    const resolved: Record<string, string> = {};
    for (const [name, value] of Object.entries(parsed)) {
      resolved[name] = environment[name] ?? expandEnvValue(value, environment, parsed);
    }
    for (const [name, value] of Object.entries(resolved)) environment[name] ??= value;
  }
  return { environment, loadedEnvFiles };
}

// Mirrors the dotenv-expand interpolation bundled in @next/env.
function expandEnvValue(
  value: string,
  environment: Readonly<Record<string, string | undefined>>,
  parsed: Readonly<Record<string, string>>,
): string {
  const interpolate = (input: string): string => {
    const last = [...input.matchAll(/(?<!\\)\$/gu)].at(-1)?.index ?? -1;
    if (last === -1) return input;
    const match = /((?<!\\)\$\{?(\w+)(?::-([^}\\]*))?\}?)/u.exec(input.slice(last));
    if (!match) return input;
    const [, reference = '', name = '', fallback] = match;
    return interpolate(input.replace(reference, environment[name] || fallback || parsed[name] || ''));
  };
  return interpolate(value).replace(/\\\$/gu, '$');
}
