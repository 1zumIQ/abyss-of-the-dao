import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { catalogAssetOrigin } from './catalog-asset-origin-address';

/**
 * Runs the development stack the Wiki browser suite tests, with catalog images
 * projected through the suite's asset origin.
 *
 * The Wiki's development start regenerates the modal assets manifest for the
 * origin it projects through, and that manifest is committed for the default
 * origin. The bytes found at start are put back on shutdown, so a run leaves
 * the working tree as it found it. The suite's Turbo task hashes its inputs
 * before it starts and caches no outputs, so the rewrite never reaches its key.
 *
 * Usage: tsx e2e/fixtures/wiki-dev-server.ts <command> [arguments...]
 */
const generatedManifest = fileURLToPath(
  new URL('../../apps/wiki/src/features/modal/assets/generated/manifest.ts', import.meta.url),
);

const [command, ...commandArguments] = process.argv.slice(2);
if (!command) throw new TypeError('Pass the development command to run');

const committedManifest = readFileSync(generatedManifest);
let restored = false;
function restoreManifest() {
  if (restored) return;
  restored = true;
  if (!readFileSync(generatedManifest).equals(committedManifest)) writeFileSync(generatedManifest, committedManifest);
}

const development = spawn(command, commandArguments, {
  env: { ...process.env, DAOYUAN_ASSET_ORIGIN: catalogAssetOrigin },
  stdio: 'inherit',
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    // Playwright signals the whole process group; restore before anything can kill this process.
    restoreManifest();
    development.kill(signal);
  });
}
development.once('exit', (code, signal) => {
  restoreManifest();
  process.exitCode = code ?? (signal ? 1 : 0);
});
