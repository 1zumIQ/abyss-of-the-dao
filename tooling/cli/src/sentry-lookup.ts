import { spawnSync } from 'node:child_process';

import { getPath } from 'sentry';

// The CLI can fall back to a saved login even with SENTRY_FORCE_ENV_TOKEN set.
if (!process.env.SENTRY_AUTH_TOKEN?.trim()) {
  console.error('SENTRY_AUTH_TOKEN is missing or blank: report missing Sentry access.');
  process.exit(1);
}

const { status, signal, error } = spawnSync(process.execPath, [getPath(), ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, SENTRY_FORCE_ENV_TOKEN: '1' },
});
if (error) console.error(`The Sentry CLI could not start (${(error as NodeJS.ErrnoException).code ?? error.name}).`);
else if (signal) console.error(`The Sentry CLI was terminated by ${signal}.`);
process.exitCode = status ?? 1;
