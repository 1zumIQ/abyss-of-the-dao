import { fileURLToPath } from 'node:url';

import {
  formatWorkshopNextBuildReport,
  readWorkshopNextBuildReport,
  verifyWorkshopNextBuild,
} from './next-build-budgets';

const appRoot = fileURLToPath(new URL('../..', import.meta.url));
const reportOnly = process.argv.includes('--report-only');
const report = reportOnly
  ? readWorkshopNextBuildReport(appRoot)
  : verifyWorkshopNextBuild(appRoot);

process.stdout.write(`${formatWorkshopNextBuildReport(report)}\n`);
