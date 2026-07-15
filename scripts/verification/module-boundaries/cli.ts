import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { moduleBoundaryConfig } from './config';
import { buildImportGraph } from './graph';
import { evaluateModuleBoundaries } from './rules';

export function validateModuleBoundaries(projectRoot = process.cwd()): number {
  const graph = buildImportGraph({
    projectRoot: path.resolve(projectRoot),
    tsconfigPath: 'tsconfig.next.json',
  });
  const report = evaluateModuleBoundaries(graph, moduleBoundaryConfig);

  if (report.issues.length === 0) {
    console.log(
      `Module boundaries passed for ${report.sourceFileCount} production sources `
      + `(${report.ratchetedViolationCount} exact legacy violations ratcheted).`,
    );
    return 0;
  }

  console.error(`Module boundary validation failed with ${report.issues.length} issue(s):`);
  for (const issue of report.issues) {
    const edge = issue.from
      ? ` ${issue.from}${issue.to ? ` -> ${issue.to}` : ''}`
      : '';
    console.error(`- [${issue.rule}]${edge}: ${issue.message}`);
  }
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = validateModuleBoundaries();
}
