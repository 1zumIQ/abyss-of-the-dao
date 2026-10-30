/** Remote credentials are provisioned only on the two Workshop Preview build triggers. */
export function workersBuildCache(source: Readonly<NodeJS.ProcessEnv>) {
  const environment = { ...source };
  const remote = environment.WORKERS_CI === '1'
    && environment.DAOYUAN_ENVIRONMENT === 'preview'
    && environment.TURBO_API
    && environment.TURBO_TEAM
    && environment.TURBO_TOKEN
    && environment.TURBO_REMOTE_CACHE_SIGNATURE_KEY;
  if (!remote) {
    // Turbo sends cache analytics even with --cache=local:rw when credentials remain.
    for (const name of ['TURBO_API', 'TURBO_TEAM', 'TURBO_TOKEN', 'TURBO_REMOTE_CACHE_SIGNATURE_KEY']) {
      delete environment[name];
    }
  }
  return {
    arguments: [
      `--cache=${remote ? 'local:rw,remote:rw' : 'local:rw'}`,
      '--remote-cache-timeout=5',
    ],
    environment,
  };
}
