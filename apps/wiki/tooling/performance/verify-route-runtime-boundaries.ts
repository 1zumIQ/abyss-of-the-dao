import { fileURLToPath } from 'node:url';

import {
  assertNextBuildFresh,
  formatWikiRouteRuntimeBoundaryReport,
  verifyWikiRouteRuntimeBoundaries,
} from './route-runtime-boundaries';

const appRoot = fileURLToPath(new URL('../..', import.meta.url));
const distDirArgument = process.argv.indexOf('--dist-dir');
const distDir = distDirArgument < 0
  ? '.next'
  : process.argv[distDirArgument + 1];

if (!distDir) {
  throw new Error('--dist-dir requires a project-local path.');
}

assertNextBuildFresh(appRoot, ['src', 'tooling', 'next.config.mjs'], distDir);

const report = verifyWikiRouteRuntimeBoundaries(appRoot, distDir);
process.stdout.write(`${formatWikiRouteRuntimeBoundaryReport(report)}\n`);
