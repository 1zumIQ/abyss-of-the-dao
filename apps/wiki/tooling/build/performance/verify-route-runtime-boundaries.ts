import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import {
  assertNextBuildFresh,
  formatWikiRouteRuntimeBoundaryReport,
  verifyWikiRouteRuntimeBoundaries,
} from './route-runtime-boundaries';

const appRoot = fileURLToPath(new URL('../../..', import.meta.url));
function parseOptions() {
  try {
    return parseArgs({
      args: process.argv.slice(2),
      options: { 'dist-dir': { type: 'string' }, 'assume-fresh': { type: 'boolean' } },
    }).values;
  } catch (error) {
    throw new Error('Usage: pnpm verify:route-runtime-boundaries [--dist-dir <project-local-path>] [--assume-fresh]', {
      cause: error,
    });
  }
}

const options = parseOptions();
const distDir = options['dist-dir'] ?? '.next';

if (!distDir) {
  throw new Error('--dist-dir requires a project-local path.');
}

assertNextBuildFresh(
  appRoot,
  ['src', 'tooling', 'next.config.mjs'],
  distDir,
  options['assume-fresh'] === true,
);

const report = verifyWikiRouteRuntimeBoundaries(appRoot, distDir);
process.stdout.write(`${formatWikiRouteRuntimeBoundaryReport(report)}\n`);
