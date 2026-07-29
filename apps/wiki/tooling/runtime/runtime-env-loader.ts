import { createRequire } from 'node:module';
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
