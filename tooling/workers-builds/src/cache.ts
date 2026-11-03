/** Child processes other than an admitted Turbo run never need cache credentials. */
export function withoutBuildCacheCredentials(source: Readonly<NodeJS.ProcessEnv>) {
  const environment = { ...source };
  for (const name of ['WORKERS_BUILD_CACHE_TOKEN', 'TURBO_TOKEN', 'TURBO_REMOTE_CACHE_SIGNATURE_KEY']) {
    delete environment[name];
  }
  return environment;
}

/** Hosted Wiki and Workshop builds share task results within each target. */
export function workersBuildCache(source: Readonly<NodeJS.ProcessEnv>) {
  // Older branches must not automatically write unsigned artifacts using a standard Turbo token.
  const environment = withoutBuildCacheCredentials(source);
  const token = source.WORKERS_BUILD_CACHE_TOKEN;
  const signatureKey = source.TURBO_REMOTE_CACHE_SIGNATURE_KEY;
  const remote = source.WORKERS_CI === '1'
    && source.TURBO_API
    && source.TURBO_TEAM
    && token
    && signatureKey;
  if (!remote) {
    // Turbo sends cache analytics even with --cache=local:rw when credentials remain.
    delete environment.TURBO_API;
    delete environment.TURBO_TEAM;
  } else {
    environment.TURBO_TOKEN = token;
    environment.TURBO_REMOTE_CACHE_SIGNATURE_KEY = signatureKey;
  }
  environment.WORKERS_BUILD_TOOLCHAIN = `${process.version}/${process.platform}/${process.arch}`;
  return {
    arguments: [
      `--cache=${remote ? 'local:rw,remote:rw' : 'local:rw'}`,
      // This limit also covers the whole artifact download, not only the connection.
      '--remote-cache-timeout=30',
    ],
    environment,
  };
}
