import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Fences hosted builds to the repository's pinned Node runtime before they
 * run Turbo, a compiler, or Wrangler. The hosting provider remains responsible
 * for provisioning this runtime through its build configuration.
 */
export function assertWorkersBuildNodeRuntime(
  monorepoRoot,
  { localRecovery = false } = {},
) {
  const manifest = JSON.parse(readFileSync(resolve(monorepoRoot, 'package.json'), 'utf8'));
  const expected = manifest.devEngines.runtime.version;
  if (process.versions.node === expected) return;

  const message = `Workers Build requires Node.js ${expected}. Found ${process.versions.node} at ${process.execPath}.`;
  const recovery = localRecovery
    ? `\nRestore the workspace runtime with pnpm runtime set node ${expected}.`
    : '';
  throw new Error(`${message}${recovery}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    assertWorkersBuildNodeRuntime(process.cwd(), { localRecovery: true });
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
