/**
 * Wrangler must read only the generated configuration and the variables a
 * command passes explicitly, never `.env`/`.dev.vars` or the whole process.
 */
const WRANGLER_ISOLATION = Object.freeze({
  CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
  CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
});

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
  return Object.assign({ ...source }, { CLOUDFLARE_ENV: '' }, WRANGLER_ISOLATION, { WRANGLER_LOG: 'error' }, extra);
}
