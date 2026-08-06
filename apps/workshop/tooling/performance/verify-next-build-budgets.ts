import { fileURLToPath } from 'node:url';

import {
  assertNextBuildFresh,
  formatWorkshopNextBuildReport,
  readWorkshopNextBuildReport,
  verifyWorkshopNextBuild,
} from './next-build-budgets';

const appRoot = fileURLToPath(new URL('../..', import.meta.url));
const assumeFresh = process.argv.includes('--assume-fresh');
const reportOnly = process.argv.includes('--report-only');
if (!reportOnly) {
  assertNextBuildFresh(
    appRoot,
    ['src', 'tooling', 'next.config.mjs'],
    '.next/build-manifest.json',
    assumeFresh,
  );
}
const report = reportOnly
  ? readWorkshopNextBuildReport(appRoot)
  : verifyWorkshopNextBuild(appRoot);

process.stdout.write(`${formatWorkshopNextBuildReport(report)}\n`);
