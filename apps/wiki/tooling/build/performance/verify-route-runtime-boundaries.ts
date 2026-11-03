import { fileURLToPath } from 'node:url';

import { parseCliOptions } from '@daoyuan/cli/parse';

import {
  assertNextBuildFresh,
  formatWikiRouteRuntimeBoundaryReport,
  verifyWikiRouteRuntimeBoundaries,
} from './route-runtime-boundaries';

const appRoot = fileURLToPath(new URL('../../..', import.meta.url));
const options = parseCliOptions({
  name: 'verify:route-runtime-boundaries',
  args: process.argv.slice(2),
  options: ['--dist-dir <distDir>', '--assume-fresh'],
  unknownError: 'Usage: pnpm verify:route-runtime-boundaries [--dist-dir <project-local-path>] [--assume-fresh]',
});
const distDir = typeof options.distDir === 'string' ? options.distDir : '.next';

if (!distDir) {
  throw new Error('--dist-dir requires a project-local path.');
}

assertNextBuildFresh(
  appRoot,
  ['src', 'tooling', 'next.config.mjs'],
  distDir,
  options.assumeFresh === true,
);

const report = verifyWikiRouteRuntimeBoundaries(appRoot, distDir);
process.stdout.write(`${formatWikiRouteRuntimeBoundaryReport(report)}\n`);
