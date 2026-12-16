import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const toolingDirectory = dirname(fileURLToPath(import.meta.url));
const workshopRoot = resolve(toolingDirectory, '../..');
const generatedRoots = Object.freeze([
  'src/app/.well-known/workflow',
  '.next/types',
  '.next/dev/types',
]);

// Retired Vercel builds generated the ignored Workflow DevKit route tree. A
// checkout that still holds one must not leak its generated HTTP runtime or
// incompatible route types into the Cloudflare build.
for (const generatedRoot of generatedRoots) {
  const target = resolve(workshopRoot, generatedRoot);
  if (relative(workshopRoot, target) !== generatedRoot) {
    throw new Error('Refusing to clean an unexpected generated root');
  }
  rmSync(target, { recursive: true, force: true });
}

// Built-in card originals ship as static assets. Their derivation is a
// server-only module, so the generator runs under the `react-server` condition.
execFileSync(
  process.execPath,
  ['--conditions=react-server', '--import', 'tsx', resolve(toolingDirectory, 'generate-card-originals.ts')],
  { cwd: workshopRoot, stdio: 'inherit' },
);
