import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

// pnpm runs this repository-level command from the root package directory.
// Read only the tooling switch; root application secrets must not leak into apps.
const envPath = resolve('.env.local');
const enabled = (process.env.DAOYUAN_VERIFY_VERCEL
  ?? (existsSync(envPath)
    ? parseEnv(readFileSync(envPath, 'utf8')).DAOYUAN_VERIFY_VERCEL
    : undefined)) === 'true';

if (enabled) {
  const result = spawnSync('pnpm', ['verify:vercel'], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.signal) {
    throw new Error(`Vercel verification terminated by ${result.signal}`);
  }
  process.exitCode = result.status ?? 1;
} else {
  process.stdout.write(
    'Skipping optional Vercel verification. Set DAOYUAN_VERIFY_VERCEL=true to enable it.\n',
  );
}
